import { describe, expect, it } from "vitest";
import { addDaysToDateKey } from "@/domain/schedule";
import { isoWithOffset, localDateKey, weekdayOfLocalDate, zonedToUtc } from "@/domain/timezone";
import { SALON_TIMEZONE, SERVICES } from "@/shared/config/salon";
import {
  dayQuickReplies,
  followUpQuickReplies,
  pickQuickReplies,
  serviceQuickReplies,
  shortDayLabel,
  shortTimeLabel,
  slotQuickReplies,
  STARTER_QUICK_REPLIES,
} from "./chat-options";

/**
 * Tests de los constructores de opciones rápidas del asistente (botones).
 * Puros y compartidos por modo IA, modo básico y demo. Sin fechas fijas:
 * todo se calcula desde hoy (invariante de AGENTS.md).
 */

function startAtOf(dateKey: string, time: string): string {
  return isoWithOffset(zonedToUtc(dateKey, time, SALON_TIMEZONE), SALON_TIMEZONE);
}

describe("STARTER_QUICK_REPLIES y followUpQuickReplies", () => {
  it("los accesos iniciales cubren reservar, disponibilidad, servicios y horario", () => {
    expect(STARTER_QUICK_REPLIES.map((o) => o.label)).toEqual([
      "Reservar",
      "Disponibilidad",
      "Servicios",
      "Horario",
    ]);
    for (const option of STARTER_QUICK_REPLIES) {
      expect(option.message.length).toBeGreaterThan(3);
    }
  });

  it("tras una operación ofrece reservar otra cita", () => {
    expect(followUpQuickReplies()).toEqual([
      { label: "Reservar otra cita", message: "Quiero reservar otra cita" },
    ]);
  });
});

describe("serviceQuickReplies", () => {
  it("un botón por servicio base, con duración en el label y nombre en el mensaje", () => {
    const options = serviceQuickReplies();
    const baseServices = SERVICES.filter((s) => s.kind === "base");
    expect(options).toHaveLength(baseServices.length);
    for (const [index, option] of options.entries()) {
      const service = baseServices[index];
      expect(option.label).toBe(`${service.name} · ${service.durationMinutes} min`);
      expect(option.message).toBe(service.name);
    }
  });

  it("no incluye complementos (nail art)", () => {
    expect(serviceQuickReplies().some((o) => o.message.includes("Nail art"))).toBe(false);
  });
});

describe("dayQuickReplies", () => {
  it("empieza hoy (o mañana si hoy es domingo) y nunca ofrece domingos", () => {
    const options = dayQuickReplies();
    expect(options.length).toBeGreaterThan(2);

    const today = localDateKey(new Date(), SALON_TIMEZONE);
    const todayOpen = weekdayOfLocalDate(today, SALON_TIMEZONE) !== "sun";
    expect(options[0].message).toBe(todayOpen ? today : addDaysToDateKey(today, 1));
    expect(options[0].label).toContain(todayOpen ? "Hoy" : "Mañana");

    for (const option of options) {
      expect(option.message).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(option.message >= today).toBe(true);
      expect(weekdayOfLocalDate(option.message, SALON_TIMEZONE)).not.toBe("sun");
    }

    // En orden ascendente.
    for (let i = 1; i < options.length; i++) {
      expect(options[i].message > options[i - 1].message).toBe(true);
    }
  });

  it("respeta el límite de opciones", () => {
    expect(dayQuickReplies({ limit: 3 })).toHaveLength(3);
  });
});

describe("shortDayLabel y shortTimeLabel", () => {
  it("la etiqueta de día lleva el día del mes", () => {
    const today = localDateKey(new Date(), SALON_TIMEZONE);
    const dayOfMonth = String(Number(today.slice(8, 10)));
    expect(shortDayLabel(today)).toContain(dayOfMonth);
  });

  it("la etiqueta de hora se expresa en la zona del salón", () => {
    const today = localDateKey(new Date(), SALON_TIMEZONE);
    expect(shortTimeLabel(startAtOf(today, "10:30"))).toBe("10:30");
    expect(shortTimeLabel(startAtOf(today, "18:00"))).toBe("18:00");
  });
});

describe("slotQuickReplies", () => {
  const today = localDateKey(new Date(), SALON_TIMEZONE);
  const slots = [
    { startAt: startAtOf(today, "10:00") },
    { startAt: startAtOf(today, "10:30") },
  ];

  it("en un paso de hora, el mensaje es la hora", () => {
    const options = slotQuickReplies(slots, "time");
    expect(options.map((o) => o.label)).toEqual(["10:00", "10:30"]);
    expect(options.map((o) => o.message)).toEqual(["10:00", "10:30"]);
  });

  it("al mostrar disponibilidad, el mensaje arranca la reserva completa", () => {
    const service = SERVICES.find((s) => s.id === "manicura-basica")!;
    const options = slotQuickReplies(slots, "booking", { service, dateKey: today });
    expect(options[0].message).toBe(
      `Quiero reservar Manicura básica el ${today} a las 10:00`,
    );
  });

  it("limita el número de botones", () => {
    expect(slotQuickReplies(slots, "time", {}, 1)).toHaveLength(1);
  });
});

describe("pickQuickReplies", () => {
  const today = localDateKey(new Date(), SALON_TIMEZONE);
  const candidates = [
    { id: "appt-1", startAt: startAtOf(today, "10:00"), serviceId: "manicura-basica" },
    { id: "appt-2", startAt: startAtOf(today, "12:00"), serviceId: "relleno-unas" },
  ];

  it("en modo numerado el mensaje es la opción y el label lleva día, hora y servicio", () => {
    const options = pickQuickReplies(candidates, "numbered");
    expect(options.map((o) => o.message)).toEqual(["1", "2"]);
    expect(options[0].label).toContain("10:00");
    expect(options[0].label).toContain("Manicura básica");
  });

  it("en modo byId el mensaje lleva el id de la cita", () => {
    const options = pickQuickReplies(candidates, "byId");
    expect(options[0].message).toContain("appt-1");
    expect(options[0].message).toContain("Sobre la cita");
  });
});
