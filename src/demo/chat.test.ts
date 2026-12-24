import { beforeEach, describe, expect, it } from "vitest";
import { addDaysToDateKey, SALON_SCHEDULE } from "@/domain/schedule";
import { isoWithOffset, localDateKey, zonedToUtc } from "@/domain/timezone";
import type { ChatMessage } from "@/shared/types";
import {
  appendDemoHistory,
  getDemoHistory,
  resetDemoChatFlows,
  runDemoChat,
  type DemoReply,
} from "./chat";
import { createAppointment, listAppointments, resetDemoStore } from "./store";

/**
 * Tests del asistente demo (reglas en español): intenciones, flujo de
 * reserva por pasos, disponibilidad, cancelación y cambio.
 * Regla transversal: nunca se confirma nada que no esté guardado.
 */

const TZ = SALON_SCHEDULE.timezone;

function futureOpenDate(minDaysAhead = 2): string {
  let key = addDaysToDateKey(localDateKey(new Date(), TZ), minDaysAhead);
  while (new Date(`${key}T12:00:00Z`).getUTCDay() === 0) key = addDaysToDateKey(key, 1);
  return key;
}

function ask(cid: string, text: string): string {
  return askFull(cid, text).reply;
}

function askFull(cid: string, text: string): DemoReply {
  const messages: ChatMessage[] = [{ role: "user", content: text }];
  return runDemoChat(cid, messages);
}

function createFutureAppointment(
  overrides: { phone?: string; time?: string; date?: string } = {},
): string {
  const date = overrides.date ?? futureOpenDate();
  const time = overrides.time ?? "10:00";
  const result = createAppointment({
    customerName: "Ana Prueba",
    customerPhone: overrides.phone ?? "600 123 456",
    serviceId: "manicura-basica",
    addonIds: [],
    startAt: isoWithOffset(zonedToUtc(date, time, TZ), TZ),
    source: "chat",
    idempotencyKey: `idem-chat-${Math.random().toString(36).slice(2).padEnd(20, "0")}`,
  });
  if (!result.ok) throw new Error(`setup fallido: ${result.failure.code}`);
  return result.value.appointment.id;
}

beforeEach(() => {
  resetDemoStore();
  resetDemoChatFlows();
});

describe("historial servidor-side (demo)", () => {
  it("guarda los mensajes y recorta a los 30 más recientes", () => {
    const cid = "c-historial";
    for (let i = 0; i < 35; i++) {
      appendDemoHistory(cid, { role: "user", content: `mensaje ${i}` });
    }
    const history = getDemoHistory(cid);
    expect(history).toHaveLength(30);
    expect(history[0].content).toBe("mensaje 5");
    expect(history[29].content).toBe("mensaje 34");
  });

  it("aisla el historial por conversación", () => {
    appendDemoHistory("c-a", { role: "user", content: "para a" });
    appendDemoHistory("c-b", { role: "user", content: "para b" });
    expect(getDemoHistory("c-a")).toHaveLength(1);
    expect(getDemoHistory("c-b")[0].content).toBe("para b");
    expect(getDemoHistory("c-inexistente")).toEqual([]);
  });
});

describe("intenciones del chat demo", () => {
  it("saluda y se presenta", () => {
    const reply = ask("c-saludo", "¡Hola!");
    expect(reply).toContain("Destellos Nails");
    expect(reply).toContain("modo demo");
  });

  it("lista el catálogo de servicios con duraciones", () => {
    const reply = ask("c-servicios", "¿Qué servicios tenéis?");
    expect(reply).toContain("Manicura básica · 45 min");
    expect(reply).toContain("Extensión de uñas · 120 min");
  });

  it("explica el horario del salón", () => {
    const reply = ask("c-horario", "¿Cuál es el horario?");
    expect(reply).toContain("10:00–19:00");
    expect(reply).toContain("Domingo: cerrado");
  });

  it("responde con ayuda ante algo no entendido", () => {
    const reply = ask("c-help", "bla bla bla");
    expect(reply).toContain("Puedo ayudarte");
    expect(reply).toContain("reservar");
  });
});

describe("flujo de reserva (chat demo)", () => {
  it("guía el flujo completo y solo confirma si quedó guardada", () => {
    const cid = "c-reserva";
    const date = futureOpenDate();

    expect(ask(cid, "reservar")).toContain("semipermanente");
    expect(ask(cid, "manicura básica")).toContain("¿Para qué día?");
    expect(ask(cid, date)).toContain("¿A qué hora");
    expect(ask(cid, "10:00")).toContain("¿Tu nombre?");
    expect(ask(cid, "Luis Demo")).toContain("teléfono");

    const reply = ask(cid, "611 222 333");
    expect(reply).toContain("✅ Cita confirmada");
    expect(reply).toContain("Luis Demo");
    expect(reply).toContain("+34611222333");

    const stored = listAppointments(date, date);
    expect(stored).toHaveLength(1);
    expect(stored[0].source).toBe("chat");
    expect(stored[0].customerPhone).toBe("+34611222333");
  });

  it("ofrece alternativas cuando la hora está ocupada", () => {
    const cid = "c-ocupada";
    const date = futureOpenDate();
    createFutureAppointment({ date, time: "10:00" });

    ask(cid, "reservar");
    ask(cid, "manicura básica");
    ask(cid, date);
    const reply = ask(cid, "10:00");

    expect(reply).toContain("no hay hueco");
    expect(reply).toContain("Disponibles");
    expect(listAppointments(date, date)).toHaveLength(1);
  });

  it("rechaza un teléfono inválido sin crear nada", () => {
    const cid = "c-tel";
    const date = futureOpenDate();

    ask(cid, "reservar");
    ask(cid, "manicura básica");
    ask(cid, date);
    ask(cid, "10:00");
    ask(cid, "Luis Demo");
    const reply = ask(cid, "12345");

    expect(reply).toContain("no parece válido");
    expect(listAppointments(date, date)).toHaveLength(0);
  });

  it("rechaza nombres demasiado cortos", () => {
    const cid = "c-nombre";
    const date = futureOpenDate();

    ask(cid, "reservar");
    ask(cid, "manicura básica");
    ask(cid, date);
    ask(cid, "10:00");
    const reply = ask(cid, "L");

    expect(reply).toContain("nombre");
    expect(listAppointments(date, date)).toHaveLength(0);
  });

  it("permite abortar el flujo con «no»", () => {
    const cid = "c-aborta";
    ask(cid, "reservar");
    ask(cid, "manicura básica");
    const reply = ask(cid, "no, mejor luego");

    expect(reply).toContain("lo dejo aquí");
    // El flujo quedó limpio: vuelve a detectar intenciones.
    expect(ask(cid, "¿Cuál es el horario?")).toContain("10:00–19:00");
  });

  it("dice que ese día está cerrado (domingo) y no avanza", () => {
    const cid = "c-domingo";
    let sunday = futureOpenDate();
    while (new Date(`${sunday}T12:00:00Z`).getUTCDay() !== 0) {
      sunday = addDaysToDateKey(sunday, 1);
    }

    ask(cid, "reservar");
    ask(cid, "manicura básica");
    const reply = ask(cid, sunday);

    expect(reply).toContain("no tengo huecos");
  });
});

describe("disponibilidad (chat demo)", () => {
  it("lista huecos libres para un servicio y día", () => {
    const cid = "c-disp";
    const date = futureOpenDate();

    expect(ask(cid, "quiero ver disponibilidad")).toContain("¿Qué servicio");
    ask(cid, "semipermanente");
    const reply = ask(cid, date);

    expect(reply).toContain("Huecos el");
    expect(reply).toContain("Manicura semipermanente");
    expect(reply).toContain(":00");
  });
});

describe("cancelación (chat demo)", () => {
  it("pide teléfono y cancela la cita encontrada", () => {
    const cid = "c-cancela";
    const date = futureOpenDate();
    createFutureAppointment({ date, time: "10:00" });

    expect(ask(cid, "quiero cancelar mi cita")).toContain("teléfono");
    const reply = ask(cid, "600 123 456");

    expect(reply).toContain("❌ Cita cancelada");
    const stored = listAppointments(date, date);
    expect(stored[0].status).toBe("cancelled");
  });

  it("no encuentra citas con ese teléfono", () => {
    const cid = "c-sin-citas";
    ask(cid, "cancelar mi cita");
    const reply = ask(cid, "699 111 222");

    expect(reply).toContain("No he encontrado citas");
  });

  it("rechaza un teléfono con formato inválido", () => {
    const cid = "c-cancela-tel";
    ask(cid, "cancelar");
    const reply = ask(cid, "hola");

    expect(reply).toContain("teléfono con el que reservaste");
  });

  it("permite elegir entre varias citas por número", () => {
    const cid = "c-varias";
    const date = futureOpenDate();
    createFutureAppointment({ date, time: "10:00" });
    createFutureAppointment({ date, time: "12:00" });

    ask(cid, "cancelar");
    const list = ask(cid, "600 123 456");
    expect(list).toContain("Tienes 2 citas");
    expect(list).toContain("1.");

    const reply = ask(cid, "1");
    expect(reply).toContain("❌ Cita cancelada");
    const stored = listAppointments(date, date);
    expect(stored.filter((a) => a.status === "cancelled")).toHaveLength(1);
  });
});

describe("cambio de cita (chat demo)", () => {
  it("cambia el horario tras validar teléfono, fecha y hora", () => {
    const cid = "c-cambia";
    const date = futureOpenDate();
    createFutureAppointment({ date, time: "10:00" });

    expect(ask(cid, "quiero cambiar mi cita")).toContain("teléfono");
    expect(ask(cid, "600 123 456")).toContain("¿Para qué día");
    expect(ask(cid, date)).toContain("¿A qué hora");
    // Hora válida también los sábados (abren hasta las 14:00).
    const reply = ask(cid, "11:30");

    expect(reply).toContain("🔁 Cita cambiada");
    const stored = listAppointments(date, date);
    expect(stored[0].startAt).toContain("T11:30:00");
    expect(stored[0].status).toBe("confirmed");
  });

  it("no mueve la cita a un hueco ocupado", () => {
    const cid = "c-cambia-ocupado";
    const date = futureOpenDate();
    createFutureAppointment({ date, time: "10:00" });
    createFutureAppointment({ date, time: "12:00", phone: "699 888 777" });

    ask(cid, "cambiar mi cita");
    ask(cid, "600 123 456");
    ask(cid, date);
    const reply = ask(cid, "12:10");

    expect(reply).toContain("No se ha podido cambiar");
    const stored = listAppointments(date, date);
    expect(stored.find((a) => a.customerPhone === "+34600123456")?.startAt).toContain(
      "T10:00:00",
    );
  });
});

describe("runDemoChat — opciones rápidas (botones)", () => {
  it("ofrece los servicios base al pedir reservar", () => {
    const result = askFull("conv-opts-1", "quiero reservar una cita");
    const labels = (result.quickReplies ?? []).map((o) => o.label);
    expect(labels.some((l) => l.includes("Manicura básica"))).toBe(true);
    expect(labels.some((l) => l.includes("Extensión de uñas"))).toBe(true);
    // El nail art es complemento: no se ofrece como servicio reservable.
    expect(labels.some((l) => l.includes("Nail art"))).toBe(false);
  });

  it("ofrece días abiertos (sin domingos) y horas reales", () => {
    const cid = "conv-opts-2";
    const date = futureOpenDate();
    ask(cid, "reservar");
    const dayResult = askFull(cid, "básica");
    const days = dayResult.quickReplies ?? [];
    expect(days.length).toBeGreaterThan(2);
    for (const option of days) {
      expect(option.message).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(new Date(`${option.message}T12:00:00Z`).getUTCDay()).not.toBe(0);
    }

    const timeResult = askFull(cid, date);
    const labels = (timeResult.quickReplies ?? []).map((o) => o.label);
    expect(labels).toContain("10:00");
    for (const option of timeResult.quickReplies ?? []) {
      expect(option.message).toMatch(/^\d{2}:\d{2}$/);
    }
  });

  it("cada hueco de la disponibilidad arranca la reserva directamente", () => {
    const cid = "conv-opts-3";
    const date = futureOpenDate();
    ask(cid, "disponibilidad");
    ask(cid, "básica");
    const result = askFull(cid, date);
    const booking = (result.quickReplies ?? []).find((o) =>
      o.message.includes("a las"),
    );
    expect(booking).toBeDefined();
    expect(booking!.message).toContain("Manicura básica");
    expect(booking!.message).toContain(date);
    // Al pulsar el hueco solo faltan nombre y teléfono.
    expect(askFull(cid, booking!.message).reply).toContain("¿Tu nombre?");
  });

  it("tras confirmar la cita ofrece reservar otra", () => {
    const cid = "conv-opts-4";
    const date = futureOpenDate();
    ask(cid, "reservar");
    ask(cid, "básica");
    ask(cid, date);
    ask(cid, "10:00");
    ask(cid, "Luis Demo");
    const result = askFull(cid, "+34611222333");
    expect(result.reply).toContain("✅ Cita confirmada");
    expect(result.quickReplies?.[0].label).toBe("Reservar otra cita");
  });
});
