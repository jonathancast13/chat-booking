import { describe, expect, it } from "vitest";
import { addDaysToDateKey } from "@/domain/schedule";
import { isoWithOffset, localDateKey, weekdayOfLocalDate, zonedToUtc } from "@/domain/timezone";
import { SALON_TIMEZONE } from "@/shared/config/salon";
import { normalizePhone } from "@/shared/phone";
import type { Appointment, AvailabilitySlot, ChatMessage } from "@/shared/types";
import type {
  AvailabilityResult,
  BookingFailureCode,
  BookingOutcome,
  CreateReservationParams,
  UpdateReservationParams,
} from "../booking/core";
import {
  runFallbackChat,
  type FallbackBackend,
  type FallbackReply,
} from "./fallback";

/**
 * Tests del asistente por reglas (modo básico) con un backend falso en
 * memoria: mismas formas de resultado que `booking/core` (BookingOutcome).
 * Sin fechas fijas: se calculan desde hoy (invariante de AGENTS.md).
 */

// ------------------------------------------------------------- backend falso

const SLOT_TIMES = ["10:00", "11:00", "12:00"];

function tzDateKey(): string {
  return localDateKey(new Date(), SALON_TIMEZONE);
}

function futureOpenDate(minDaysAhead = 2): string {
  let key = addDaysToDateKey(tzDateKey(), minDaysAhead);
  while (new Date(`${key}T12:00:00Z`).getUTCDay() === 0) key = addDaysToDateKey(key, 1);
  return key;
}

function startAtOf(dateKey: string, time: string): string {
  return isoWithOffset(zonedToUtc(dateKey, time, SALON_TIMEZONE), SALON_TIMEZONE);
}

function fail(code: BookingFailureCode, message: string) {
  return { ok: false as const, failure: { code, message, confirmed: false as const } };
}

function makeBackend() {
  const appointments = new Map<string, Appointment>();
  const byIdempotency = new Map<string, string>();
  const flows = new Map<string, unknown>();

  function slotsFor(dateKey: string): AvailabilitySlot[] {
    return SLOT_TIMES.map((time) => startAtOf(dateKey, time)).filter(
      (startAt) =>
        ![...appointments.values()].some(
          (a) => a.status === "confirmed" && a.startAt === startAt,
        ),
    ).map((startAt) => ({ startAt, durationMinutes: 45 }));
  }

  function nextId(): string {
    return `appt-${appointments.size + 1}`;
  }

  const backend: FallbackBackend = {
    async getAvailability(params): Promise<BookingOutcome<AvailabilityResult>> {
      return {
        ok: true,
        value: {
          date: params.date,
          serviceId: params.serviceId,
          durationMinutes: 45,
          slots: slotsFor(params.date),
        },
      };
    },
    async createReservation(
      params: CreateReservationParams,
    ): Promise<BookingOutcome<{ appointment: Appointment; replay: boolean }>> {
      const existingId = byIdempotency.get(params.idempotencyKey);
      if (existingId) {
        return { ok: true, value: { appointment: appointments.get(existingId)!, replay: true } };
      }
      if ([...appointments.values()].some((a) => a.status === "confirmed" && a.startAt === params.startAt)) {
        return fail("slot_unavailable", "Ese horario ya no está disponible. Elige otra hora.");
      }
      const appointment: Appointment = {
        id: nextId(),
        startAt: params.startAt,
        durationMinutes: 45,
        serviceId: params.serviceId,
        addonIds: params.addonIds,
        customerName: params.customerName,
        customerPhone: normalizePhone(params.customerPhone),
        status: "confirmed",
        attendance: "pending",
        source: params.source,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      appointments.set(appointment.id, appointment);
      byIdempotency.set(params.idempotencyKey, appointment.id);
      return { ok: true, value: { appointment, replay: false } };
    },
    async updateReservation(
      params: UpdateReservationParams,
    ): Promise<BookingOutcome<{ appointment: Appointment }>> {
      const current = appointments.get(params.appointmentId);
      if (!current) return fail("not_found", "Cita no encontrada.");
      if (
        params.actor === "chat" &&
        params.customerPhone &&
        normalizePhone(params.customerPhone) !== current.customerPhone
      ) {
        return fail("phone_mismatch", "El teléfono no coincide con el de la reserva.");
      }
      const startAt = params.patch.startAt ?? current.startAt;
      if (
        [...appointments.values()].some(
          (a) => a.status === "confirmed" && a.id !== current.id && a.startAt === startAt,
        )
      ) {
        return fail("slot_unavailable", "Ese horario ya no está disponible. Elige otra hora.");
      }
      const updated: Appointment = { ...current, startAt, updatedAt: new Date().toISOString() };
      appointments.set(updated.id, updated);
      return { ok: true, value: { appointment: updated } };
    },
    async cancelReservation(params): Promise<
      BookingOutcome<{ appointment: Appointment; alreadyCancelled: boolean }>
    > {
      const current = appointments.get(params.appointmentId);
      if (!current) return fail("not_found", "Cita no encontrada.");
      if (
        params.customerPhone &&
        normalizePhone(params.customerPhone) !== current.customerPhone
      ) {
        return fail("phone_mismatch", "El teléfono no coincide con el de la reserva.");
      }
      const alreadyCancelled = current.status === "cancelled";
      const updated: Appointment = { ...current, status: "cancelled", updatedAt: new Date().toISOString() };
      appointments.set(updated.id, updated);
      return { ok: true, value: { appointment: updated, alreadyCancelled } };
    },
    async listAppointments(fromDateKey, toDateKey) {
      return [...appointments.values()].filter((a) => {
        const key = localDateKey(new Date(a.startAt), SALON_TIMEZONE);
        return key >= fromDateKey && key <= toDateKey;
      });
    },
    async getAppointment(id) {
      return appointments.get(id) ?? null;
    },
    async loadFlow(conversationId) {
      return flows.get(conversationId) ?? null;
    },
    async saveFlow(conversationId, flow) {
      if (flow === null) flows.delete(conversationId);
      else flows.set(conversationId, flow);
    },
  };

  return {
    backend,
    appointments,
    flows,
    seed(partial: Partial<Appointment>): Appointment {
      const appointment: Appointment = {
        id: partial.id ?? nextId(),
        startAt: partial.startAt ?? startAtOf(futureOpenDate(), "11:00"),
        durationMinutes: 45,
        serviceId: partial.serviceId ?? "manicura-basica",
        addonIds: partial.addonIds ?? [],
        customerName: partial.customerName ?? "Ana Pérez",
        customerPhone: normalizePhone(partial.customerPhone ?? "600123456"),
        status: partial.status ?? "confirmed",
        attendance: "pending",
        source: "manual",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      appointments.set(appointment.id, appointment);
      return appointment;
    },
  };
}

// --------------------------------------------------------------- utilidades

function makeRunner(backend: FallbackBackend) {
  const history: ChatMessage[] = [];
  async function askFull(text: string): Promise<FallbackReply> {
    history.push({ role: "user", content: text });
    const result = await runFallbackChat("conv-test", history, backend);
    history.push({ role: "assistant", content: result.reply });
    return result;
  }
  async function ask(text: string): Promise<string> {
    return (await askFull(text)).reply;
  }
  return { ask, askFull };
}

// ------------------------------------------------------------------ tests

describe("runFallbackChat — intenciones simples", () => {
  it("saluda con el modo básico", async () => {
    const { backend } = makeBackend();
    const { ask } = makeRunner(backend);
    const reply = await ask("hola");
    expect(reply).toContain("modo básico");
  });

  it("lista servicios", async () => {
    const { backend } = makeBackend();
    const { ask } = makeRunner(backend);
    const reply = await ask("¿qué servicios tenéis?");
    expect(reply).toContain("Catálogo Destellos Nails");
    expect(reply).toContain("Manicura");
  });

  it("responde el horario", async () => {
    const { backend } = makeBackend();
    const { ask } = makeRunner(backend);
    const reply = await ask("¿cuál es el horario?");
    expect(reply).toContain("Horario");
    expect(reply).toContain("10:00–19:00");
  });

  it("ayuda ante mensajes no reconocidos", async () => {
    const { backend } = makeBackend();
    const { ask } = makeRunner(backend);
    const reply = await ask("bla bla bla");
    expect(reply).toContain("Puedo ayudarte con");
  });
});

describe("runFallbackChat — disponibilidad", () => {
  it("consulta huecos por servicio y día", async () => {
    const { backend } = makeBackend();
    const { ask } = makeRunner(backend);
    await ask("disponibilidad");
    await ask("básica");
    const date = futureOpenDate();
    const reply = await ask(date);
    expect(reply).toContain("Huecos el");
    expect(reply).toContain("10:00");
    expect(reply).toContain("reservar");
  });

  it("dice que no hay huecos cuando todos están ocupados", async () => {
    const fake = makeBackend();
    for (const time of SLOT_TIMES) fake.seed({ startAt: startAtOf(futureOpenDate(), time) });
    const { ask } = makeRunner(fake.backend);
    await ask("disponibilidad");
    await ask("básica");
    const reply = await ask(futureOpenDate());
    expect(reply).toContain("No hay huecos");
  });
});

describe("runFallbackChat — reserva", () => {
  it("guía la reserva paso a paso y confirma solo al guardar", async () => {
    const fake = makeBackend();
    const { ask } = makeRunner(fake.backend);
    await ask("quiero reservar una cita");
    const serviceName = await ask("semipermanente");
    expect(serviceName).toContain("Manicura semipermanente");
    const date = futureOpenDate();
    const dateReply = await ask(date);
    expect(dateReply).toContain("¿A qué hora");
    const timeReply = await ask("10:00");
    expect(timeReply).toContain("¿Tu nombre?");
    const nameReply = await ask("Ana Pérez");
    expect(nameReply).toContain("teléfono");
    const final = await ask("600 123 456");
    expect(final).toContain("✅ Cita confirmada");
    expect(final).toContain("Ana Pérez");
    expect(final).toContain("600123456"); // normalizado por el backend

    const stored = [...fake.appointments.values()];
    expect(stored).toHaveLength(1);
    expect(stored[0].startAt).toContain(date);
    expect(stored[0].startAt).toContain("10:00");
    expect(stored[0].serviceId).toBe("manicura-semipermanente");
    expect(stored[0].source).toBe("chat");
    expect(stored[0].customerPhone).toBe(normalizePhone("600 123 456"));
    expect(fake.flows.size).toBe(0);
  });

  it("rechaza un teléfono inválido sin guardar nada", async () => {
    const fake = makeBackend();
    const { ask } = makeRunner(fake.backend);
    await ask("reservar");
    await ask("básica");
    await ask(futureOpenDate());
    await ask("11:00");
    await ask("Ana Pérez");
    const reply = await ask("12345");
    expect(reply).toContain("teléfono no parece válido");
    expect(fake.appointments.size).toBe(0);
    expect(fake.flows.size).toBe(1);
  });

  it("no confirma cuando el hueco ya está ocupado", async () => {
    const fake = makeBackend();
    const { ask } = makeRunner(fake.backend);
    await ask("reservar");
    await ask("básica");
    await ask(futureOpenDate());
    await ask("10:00");
    await ask("Ana Pérez");
    // Otro cliente ocupa el hueco elegido entre la elección y el guardado.
    fake.seed({ startAt: startAtOf(futureOpenDate(), "10:00"), customerPhone: "699000111" });
    const reply = await ask("600 123 456");
    expect(reply).toContain("no está confirmada");
    expect(fake.appointments.size).toBe(1);
  });

  it("aborta el flujo con «no, mejor luego»", async () => {
    const fake = makeBackend();
    const { ask } = makeRunner(fake.backend);
    await ask("reservar");
    expect(fake.flows.size).toBe(1);
    const reply = await ask("no, mejor luego");
    expect(reply).toContain("lo dejo aquí");
    expect(fake.flows.size).toBe(0);
    expect(fake.appointments.size).toBe(0);
  });
});

describe("runFallbackChat — cancelar", () => {
  it("cancela la única cita futura del teléfono", async () => {
    const fake = makeBackend();
    const appointment = fake.seed({ customerPhone: "600123456" });
    const { ask } = makeRunner(fake.backend);
    await ask("necesito cancelar mi cita");
    const phoneReply = await ask("600 123 456");
    expect(phoneReply).toContain("❌ Cita cancelada");
    expect(fake.appointments.get(appointment.id)!.status).toBe("cancelled");
    expect(fake.flows.size).toBe(0);
  });

  it("pide elegir cuando hay varias citas", async () => {
    const fake = makeBackend();
    fake.seed({ startAt: startAtOf(futureOpenDate(), "10:00"), customerPhone: "600123456" });
    fake.seed({ startAt: startAtOf(futureOpenDate(), "12:00"), customerPhone: "600123456" });
    const { ask } = makeRunner(fake.backend);
    await ask("cancelar");
    const list = await ask("600 123 456");
    expect(list).toContain("Tienes 2 citas");
    expect(list).toContain("responde con el número");
    const reply = await ask("2");
    expect(reply).toContain("❌ Cita cancelada");
    expect([...fake.appointments.values()].filter((a) => a.status === "cancelled")).toHaveLength(1);
  });

  it("informa de que no hay citas futuras", async () => {
    const fake = makeBackend();
    const { ask } = makeRunner(fake.backend);
    await ask("cancelar");
    const reply = await ask("699 111 222");
    expect(reply).toContain("No he encontrado citas futuras");
  });
});

describe("runFallbackChat — cambiar", () => {
  it("mueve la cita a otro día y hora", async () => {
    const fake = makeBackend();
    const appointment = fake.seed({
      startAt: startAtOf(futureOpenDate(), "10:00"),
      customerPhone: "600123456",
    });
    const { ask } = makeRunner(fake.backend);
    await ask("quiero cambiar mi cita");
    await ask("600 123 456");
    const newDate = futureOpenDate(4);
    await ask(newDate);
    const reply = await ask("12:00");
    expect(reply).toContain("🔁 Cita cambiada");
    const updated = fake.appointments.get(appointment.id)!;
    expect(updated.startAt).toContain(newDate);
    expect(updated.startAt).toContain("12:00");
  });
});

describe("runFallbackChat — recuperación desde el historial", () => {
  it("completa la reserva con los datos dados en turnos previos", async () => {
    // Simula un cambio de modo: la IA atendió las preguntas y el modo básico
    // recibe el teléfono; debe reconstruir el flujo desde el historial.
    const fake = makeBackend();
    const backend = fake.backend;
    const date = futureOpenDate();
    const history: ChatMessage[] = [
      { role: "user", content: "hola, quiero reservar manicura basica el " + date + " a las 11:00, me llamo Ana Prueba, mi telefono es 600111222" },
      { role: "assistant", content: "¡Perfecto! ¿Confirmo la reserva?" },
      { role: "user", content: "sí, adelante" },
    ];
    const { reply } = await runFallbackChat("conv-mixed", history, backend);
    expect(reply).toContain("✅ Cita confirmada");
    const stored = [...fake.appointments.values()];
    expect(stored).toHaveLength(1);
    expect(stored[0].customerName).toBe("Ana Prueba");
    expect(stored[0].customerPhone).toContain("600111222");
    expect(stored[0].startAt).toContain(date);
  });

  it("continúa un flujo interrumpido preguntando solo lo que falta", async () => {
    const fake = makeBackend();
    const backend = fake.backend;
    const history: ChatMessage[] = [
      { role: "user", content: "quiero reservar una cita" },
      { role: "assistant", content: "¿Qué servicio?" },
      { role: "user", content: "semipermanente" },
    ];
    const { reply } = await runFallbackChat("conv-partial", history, backend);
    expect(reply).toContain("¿Para qué día?");
    // El paso guardado debe arrancar en la fecha, con el servicio ya elegido.
    const flow = fake.flows.get("conv-partial") as { step: string; serviceId?: string };
    expect(flow.step).toBe("date");
    expect(flow.serviceId).toBe("manicura-semipermanente");
  });
});

describe("runFallbackChat — opciones rápidas (botones)", () => {
  it("ofrece los servicios base como botones al pedir reservar", async () => {
    const { backend } = makeBackend();
    const { askFull } = makeRunner(backend);
    const result = await askFull("quiero reservar una cita");
    const labels = (result.quickReplies ?? []).map((o) => o.label);
    expect(labels.some((l) => l.includes("Manicura básica"))).toBe(true);
    expect(labels.some((l) => l.includes("Extensión de uñas"))).toBe(true);
    // Solo servicios base: el nail art es complemento, no se reserva solo.
    expect(labels.some((l) => l.includes("Nail art"))).toBe(false);
  });

  it("ofrece días abiertos desde hoy, sin domingos", async () => {
    const { backend } = makeBackend();
    const { askFull } = makeRunner(backend);
    await askFull("reservar");
    const result = await askFull("básica");
    const options = result.quickReplies ?? [];
    expect(options.length).toBeGreaterThan(2);

    // Sin fechas fijas: hoy es el primer día salvo que sea domingo (cerrado).
    const today = localDateKey(new Date(), SALON_TIMEZONE);
    const todayOpen = weekdayOfLocalDate(today, SALON_TIMEZONE) !== "sun";
    expect(options[0].message).toBe(todayOpen ? today : addDaysToDateKey(today, 1));
    expect(options[0].label).toContain(todayOpen ? "Hoy" : "Mañana");

    for (const option of options) {
      expect(option.message).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(option.message >= today).toBe(true);
      expect(weekdayOfLocalDate(option.message, SALON_TIMEZONE)).not.toBe("sun");
    }
  });

  it("ofrece los huecos reales del día como botones de hora", async () => {
    const { backend } = makeBackend();
    const { askFull } = makeRunner(backend);
    await askFull("reservar");
    await askFull("básica");
    const result = await askFull(futureOpenDate());
    const options = result.quickReplies ?? [];
    expect(options.map((o) => o.label)).toContain("10:00");
    expect(options.map((o) => o.label)).toContain("11:00");
    // En el paso de hora, el mensaje del botón es la hora que se envía.
    for (const option of options) expect(option.message).toMatch(/^\d{2}:\d{2}$/);
  });

  it("cada hueco de la disponibilidad arranca su propia reserva", async () => {
    const { backend } = makeBackend();
    const { askFull } = makeRunner(backend);
    await askFull("disponibilidad");
    await askFull("básica");
    const date = futureOpenDate();
    const result = await askFull(date);
    const booking = (result.quickReplies ?? []).find((o) =>
      o.message.includes("a las"),
    );
    expect(booking).toBeDefined();
    expect(booking!.message).toContain("Manicura básica");
    expect(booking!.message).toContain(date);
  });

  it("al elegir entre varias citas ofrece botones numerados", async () => {
    const fake = makeBackend();
    fake.seed({ startAt: startAtOf(futureOpenDate(), "10:00"), customerPhone: "600123456" });
    fake.seed({ startAt: startAtOf(futureOpenDate(), "12:00"), customerPhone: "600123456" });
    const { askFull } = makeRunner(fake.backend);
    await askFull("cancelar");
    const list = await askFull("600 123 456");
    expect(list.quickReplies).toHaveLength(2);
    expect(list.quickReplies![0].message).toBe("1");
    expect(list.quickReplies![0].label).toContain("10:00");
    expect(list.quickReplies![1].message).toBe("2");
  });

  it("tras confirmar la cita ofrece reservar otra", async () => {
    const fake = makeBackend();
    const { askFull } = makeRunner(fake.backend);
    await askFull("reservar");
    await askFull("básica");
    await askFull(futureOpenDate());
    await askFull("10:00");
    await askFull("Ana Pérez");
    const result = await askFull("600 123 456");
    expect(result.reply).toContain("✅ Cita confirmada");
    expect(result.quickReplies?.[0].label).toBe("Reservar otra cita");
    expect(result.quickReplies?.[0].message).toBe("Quiero reservar otra cita");
  });

  it("el nombre y el teléfono se piden sin botones", async () => {
    const fake = makeBackend();
    const { askFull } = makeRunner(fake.backend);
    await askFull("reservar");
    await askFull("básica");
    await askFull(futureOpenDate());
    await askFull("10:00");
    const name = await askFull("Ana Pérez");
    expect(name.quickReplies ?? []).toHaveLength(0);
    const phone = await askFull("600 123 456");
    expect(phone.reply).toContain("✅ Cita confirmada");
  });
});

describe("runFallbackChat — botones del modo IA (id de cita)", () => {
  // El backend real usa randomUUID(): los ids de la interfaz tienen forma UUID.
  const UUID_1 = "11111111-2222-4333-8444-555555555555";

  it("cancela la cita elegida con el botón que trae el appointmentId", async () => {
    const fake = makeBackend();
    const appointment = fake.seed({ id: UUID_1, customerPhone: "600123456" });
    const history: ChatMessage[] = [
      { role: "user", content: "Quiero cancelar mi cita" },
      { role: "assistant", content: "¿Con qué teléfono reservaste?" },
      { role: "user", content: "600 123 456" },
      { role: "assistant", content: "He encontrado tu cita." },
      {
        role: "user",
        content: `Sobre la cita ${appointment.id} (vie 25 · 11:00 · Manicura básica)`,
      },
    ];
    const { reply } = await runFallbackChat("conv-pick-id", history, fake.backend);
    expect(reply).toContain("❌ Cita cancelada");
    expect(fake.appointments.get(appointment.id)!.status).toBe("cancelled");
  });

  it("prepara el cambio de la cita elegida y solo pide el día", async () => {
    const fake = makeBackend();
    const appointment = fake.seed({ id: UUID_1, customerPhone: "600123456" });
    const history: ChatMessage[] = [
      { role: "user", content: "Quiero cambiar mi cita" },
      { role: "user", content: "600 123 456" },
      {
        role: "user",
        content: `Sobre la cita ${appointment.id} (vie 25 · 11:00 · Manicura básica)`,
      },
    ];
    const { reply, quickReplies } = await runFallbackChat(
      "conv-pick-id-change",
      history,
      fake.backend,
    );
    expect(reply).toContain("¿Para qué día");
    // El flujo arranca en el día, con la cita y el teléfono ya elegidos.
    const flow = fake.flows.get("conv-pick-id-change") as {
      step: string;
      appointmentId?: string;
      phone?: string;
    };
    expect(flow.step).toBe("date");
    expect(flow.appointmentId).toBe(appointment.id);
    expect(flow.phone).toBe("600 123 456");
    expect((quickReplies ?? []).length).toBeGreaterThan(0);
  });

  it("sin contexto de cancelar/cambiar no inventa operaciones", async () => {
    const fake = makeBackend();
    const appointment = fake.seed({ id: UUID_1 });
    const history: ChatMessage[] = [
      { role: "user", content: `Sobre la cita ${appointment.id} (vie 25 · 11:00 · Manicura básica)` },
    ];
    const { reply } = await runFallbackChat("conv-pick-id-lost", history, fake.backend);
    expect(reply).toContain("cancelar");
    expect(reply).toContain("cambiar");
    expect(fake.appointments.get(appointment.id)!.status).toBe("confirmed");
  });
});
