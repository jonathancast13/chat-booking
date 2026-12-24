import { beforeEach, describe, expect, it, vi } from "vitest";
import { SALON_SCHEDULE } from "@/domain/schedule";
import { isoWithOffset, localDateKey, zonedToUtc } from "@/domain/timezone";
import { normalizePhone } from "@/shared/phone";
import {
  cancelAppointment,
  checkChatPolicy,
  createAppointment,
  getAppointment,
  getAvailability,
  hasEnded,
  listAppointments,
  resetDemoStore,
  setAttendance,
  updateAppointment,
} from "./store";

/**
 * Tests del store en memoria del modo demo: replica las reglas del backend
 * real (rejilla, horario, solapes, idempotencia, asistencia pasada).
 */

const TZ = SALON_SCHEDULE.timezone;

/** Próxima fecha local abierta (lun–sáb), al menos 2 días por delante. */
function futureOpenDate(minDaysAhead = 2): string {
  let key = addDays(localDateKey(new Date(), TZ), minDaysAhead);
  while (new Date(`${key}T12:00:00Z`).getUTCDay() === 0) key = addDays(key, 1);
  return key;
}

/** Próximo domingo (salón cerrado). */
function futureSunday(minDaysAhead = 2): string {
  let key = addDays(localDateKey(new Date(), TZ), minDaysAhead);
  while (new Date(`${key}T12:00:00Z`).getUTCDay() !== 0) key = addDays(key, 1);
  return key;
}

function addDays(dateKey: string, days: number): string {
  return new Date(Date.parse(`${dateKey}T00:00:00Z`) + days * 86400000)
    .toISOString()
    .slice(0, 10);
}

function startAt(dateKey: string, time: string): string {
  return isoWithOffset(zonedToUtc(dateKey, time, TZ), TZ);
}

function makeCreate(overrides: Partial<Parameters<typeof createAppointment>[0]> = {}) {
  return {
    customerName: "Ana Prueba",
    customerPhone: "600 123 456",
    serviceId: "manicura-basica",
    addonIds: [] as string[],
    startAt: startAt(futureOpenDate(), "10:00"),
    source: "manual" as const,
    idempotencyKey: "idem-key-0000000000000001",
    ...overrides,
  };
}

beforeEach(() => {
  resetDemoStore();
});

describe("createAppointment (demo)", () => {
  it("crea una cita y normaliza el teléfono a E.164", () => {
    const result = createAppointment(makeCreate());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.replay).toBe(false);
    expect(result.value.appointment.customerPhone).toBe("+34600123456");
    expect(result.value.appointment.status).toBe("confirmed");
    expect(result.value.appointment.attendance).toBe("pending");
  });

  it("es idempotente: la misma clave devuelve la misma cita (replay)", () => {
    const params = makeCreate();
    const first = createAppointment(params);
    const second = createAppointment(params);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(second.value.replay).toBe(true);
    expect(second.value.appointment.id).toBe(first.value.appointment.id);
    expect(listAppointments(params.startAt.slice(0, 10), params.startAt.slice(0, 10))).toHaveLength(1);
  });

  it("rechaza solapes con otra cita (slot_unavailable)", () => {
    const date = futureOpenDate();
    expect(createAppointment(makeCreate({ startAt: startAt(date, "10:00") })).ok).toBe(true);
    const overlap = createAppointment(
      makeCreate({ startAt: startAt(date, "10:10"), idempotencyKey: "idem-key-0000000000000002" }),
    );
    expect(overlap.ok).toBe(false);
    if (overlap.ok) return;
    expect(overlap.failure.code).toBe("slot_unavailable");
    expect(overlap.failure.confirmed).toBe(false);
  });

  it("permite la cita contigua cuando termina el margen (11:00 libre a las 10:00)", () => {
    const date = futureOpenDate();
    createAppointment(makeCreate({ startAt: startAt(date, "10:00") }));
    const next = createAppointment(
      makeCreate({ startAt: startAt(date, "11:00"), idempotencyKey: "idem-key-0000000000000003" }),
    );
    expect(next.ok).toBe(true);
  });

  it("rechaza servicios inexistentes (invalid_service)", () => {
    const result = createAppointment(makeCreate({ serviceId: "no-existe" }));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.code).toBe("invalid_service");
  });

  it("rechaza un complemento como servicio base (invalid_service)", () => {
    const result = createAppointment(makeCreate({ serviceId: "nail-art-sencillo" }));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.code).toBe("invalid_service");
  });

  it("rechaza inicios en el pasado (invalid_start)", () => {
    const result = createAppointment(
      makeCreate({ startAt: startAt(addDays(localDateKey(new Date(), TZ), -3), "10:00") }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.code).toBe("invalid_start");
  });

  it("rechaza domingos porque el salón está cerrado", () => {
    const result = createAppointment(makeCreate({ startAt: startAt(futureSunday(), "10:00") }));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.code).toBe("invalid_start");
  });

  it("rechaza inicios fuera de la rejilla de 10 minutos", () => {
    const result = createAppointment(makeCreate({ startAt: startAt(futureOpenDate(), "10:05") }));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.code).toBe("invalid_start");
  });

  it("rechaza inicios fuera del horario de apertura", () => {
    const result = createAppointment(makeCreate({ startAt: startAt(futureOpenDate(), "09:00") }));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.code).toBe("invalid_start");
  });
});

describe("listAppointments y cancelación (demo)", () => {
  it("lista solo el rango pedido y ordenado por inicio", () => {
    const date = futureOpenDate();
    createAppointment(makeCreate({ startAt: startAt(date, "12:00") }));
    createAppointment(
      makeCreate({ startAt: startAt(date, "10:00"), idempotencyKey: "idem-key-0000000000000004" }),
    );
    let otherDay = addDays(date, 1);
    while (new Date(`${otherDay}T12:00:00Z`).getUTCDay() === 0) otherDay = addDays(otherDay, 1);
    createAppointment(
      makeCreate({ startAt: startAt(otherDay, "10:00"), idempotencyKey: "idem-key-0000000000000005" }),
    );

    const day = listAppointments(date, date);
    expect(day).toHaveLength(2);
    expect(day[0].startAt < day[1].startAt).toBe(true);
    expect(listAppointments(date, date)).toHaveLength(2);  });

  it("cancela una cita y libera su hueco", () => {
    const date = futureOpenDate();
    const created = createAppointment(makeCreate({ startAt: startAt(date, "10:00") }));
    if (!created.ok) throw new Error("setup");

    const cancelled = cancelAppointment(created.value.appointment.id);
    expect(cancelled.ok).toBe(true);
    if (!cancelled.ok) return;
    expect(cancelled.value.appointment.status).toBe("cancelled");

    // El hueco queda libre para otra reserva.
    const again = createAppointment(
      makeCreate({ startAt: startAt(date, "10:00"), idempotencyKey: "idem-key-0000000000000006" }),
    );
    expect(again.ok).toBe(true);
  });

  it("repetir la cancelación es un replay (ya cancelada)", () => {
    const created = createAppointment(makeCreate());
    if (!created.ok) throw new Error("setup");
    cancelAppointment(created.value.appointment.id);
    const again = cancelAppointment(created.value.appointment.id);
    expect(again.ok).toBe(true);
    if (!again.ok) return;
    expect(again.value.alreadyCancelled).toBe(true);
  });

  it("cancelar una cita inexistente da not_found", () => {
    const result = cancelAppointment("id-inexistente");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.code).toBe("not_found");
  });
});

describe("updateAppointment (demo)", () => {
  it("cambia el inicio y resetea la asistencia", () => {
    const date = futureOpenDate();
    const created = createAppointment(makeCreate({ startAt: startAt(date, "10:00") }));
    if (!created.ok) throw new Error("setup");
    setAttendance(created.value.appointment.id, "attended");

    const result = updateAppointment({
      appointmentId: created.value.appointment.id,
      // Hora válida también los sábados (abren hasta las 14:00).
      patch: { startAt: startAt(date, "11:30") },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.appointment.startAt).toBe(startAt(date, "11:30"));
    expect(result.value.appointment.attendance).toBe("pending");
  });

  it("revalida disponibilidad: no mueve a un hueco ocupado", () => {
    const date = futureOpenDate();
    const a = createAppointment(makeCreate({ startAt: startAt(date, "10:00") }));
    const b = createAppointment(
      makeCreate({ startAt: startAt(date, "12:00"), idempotencyKey: "idem-key-0000000000000007" }),
    );
    if (!a.ok || !b.ok) throw new Error("setup");

    const result = updateAppointment({
      appointmentId: b.value.appointment.id,
      patch: { startAt: startAt(date, "10:10") },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.code).toBe("slot_unavailable");
    expect(result.failure.confirmed).toBe(false);
  });

  it("no modifica una cita cancelada", () => {
    const date = futureOpenDate();
    const created = createAppointment(makeCreate({ startAt: startAt(date, "10:00") }));
    if (!created.ok) throw new Error("setup");
    cancelAppointment(created.value.appointment.id);

    const result = updateAppointment({
      appointmentId: created.value.appointment.id,
      patch: { startAt: startAt(date, "11:30") },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.code).toBe("cancelled_appointment");
  });

  it("devuelve not_found si la cita no existe", () => {
    const result = updateAppointment({ appointmentId: "nope", patch: {} });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.code).toBe("not_found");
  });
});

describe("asistencia y política del chat (demo)", () => {
  it("registra asistencia en una cita terminada", () => {
    // Se crea la cita "en el pasado" con relojes falsos: el store rechaza
    // correctamente crear inicios pasados con el reloj real.
    const realNow = new Date();
    const past = addDays(localDateKey(realNow, TZ), -4);
    let backdate = past;
    while (new Date(`${backdate}T12:00:00Z`).getUTCDay() === 0) {
      backdate = addDays(backdate, -1);
    }

    vi.useFakeTimers();
    vi.setSystemTime(zonedToUtc(backdate, "08:00", TZ));
    const created = createAppointment(makeCreate({ startAt: startAt(backdate, "10:00") }));
    vi.setSystemTime(realNow);
    vi.useRealTimers();

    expect(created.ok).toBe(true);
    if (!created.ok) return;

    expect(hasEnded(created.value.appointment)).toBe(true);

    const result = setAttendance(created.value.appointment.id, "no_show");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.attendance).toBe("no_show");
    expect(getAppointment(result.value.id)?.attendance).toBe("no_show");
  });

  it("hasEnded es false para una cita futura", () => {
    const created = createAppointment(makeCreate());
    if (!created.ok) throw new Error("setup");
    expect(hasEnded(created.value.appointment)).toBe(false);
  });

  it("política del chat: pide teléfono si falta", () => {
    const created = createAppointment(makeCreate());
    if (!created.ok) throw new Error("setup");
    const failure = checkChatPolicy(created.value.appointment, undefined);
    expect(failure?.code).toBe("phone_required");
    expect(failure?.confirmed).toBe(false);
  });

  it("política del chat: rechaza un teléfono que no coincide", () => {
    const created = createAppointment(makeCreate());
    if (!created.ok) throw new Error("setup");
    const failure = checkChatPolicy(created.value.appointment, "699 999 888");
    expect(failure?.code).toBe("phone_mismatch");
  });

  it("política del chat: exige 12 horas de antelación", () => {
    const created = createAppointment(makeCreate());
    if (!created.ok) throw new Error("setup");
    // Mismo teléfono (normalizado), pero cita a menos de 12 h.
    const near = { ...created.value.appointment, startAt: new Date(Date.now() + 3600000).toISOString() };
    const failure = checkChatPolicy(near, "600 123 456");
    expect(failure?.code).toBe("policy_lead_time");
    expect(normalizePhone("600 123 456")).toBe("+34600123456");
  });

  it("política del chat: aprueba con teléfono correcto y antelación", () => {
    const created = createAppointment(makeCreate());
    if (!created.ok) throw new Error("setup");
    expect(checkChatPolicy(created.value.appointment, "600 123 456")).toBeNull();
  });
});

describe("getAvailability (demo)", () => {
  it("ofrece huecos en día abierto y los libera al cancelar", () => {
    const date = futureOpenDate();
    const busy = getAvailability({ date, serviceId: "manicura-basica", addonIds: [] });
    expect(busy.ok).toBe(true);
    if (!busy.ok) return;
    expect(busy.value.slots.length).toBeGreaterThan(0);

    const created = createAppointment(makeCreate({ startAt: startAt(date, "10:00") }));
    if (!created.ok) throw new Error("setup");

    const after = getAvailability({ date, serviceId: "manicura-basica", addonIds: [] });
    expect(after.ok).toBe(true);
    if (!after.ok) return;
    expect(after.value.slots.some((s) => s.startAt === startAt(date, "10:00"))).toBe(false);
    expect(after.value.slots.some((s) => s.startAt === startAt(date, "11:00"))).toBe(true);
  });

  it("devuelve sin huecos los domingos (cerrado)", () => {
    const result = getAvailability({
      date: futureSunday(),
      serviceId: "manicura-basica",
      addonIds: [],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.slots).toHaveLength(0);
  });

  it("suma los complementos a la duración", () => {
    const result = getAvailability({
      date: futureOpenDate(),
      serviceId: "manicura-basica",
      addonIds: ["nail-art-sencillo"],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.durationMinutes).toBe(75);
  });

  it("rechaza servicios inexistentes", () => {
    const result = getAvailability({
      date: futureOpenDate(),
      serviceId: "no-existe",
      addonIds: [],
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.code).toBe("invalid_service");
  });
});
