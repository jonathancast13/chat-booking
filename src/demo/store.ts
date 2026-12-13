import { randomUUID } from "node:crypto";
import { resolveDuration } from "@/domain/booking";
import { filterFreeStarts } from "@/domain/availability";
import {
  addDaysToDateKey,
  generateStartCandidates,
  occupancySlotKeys,
  SALON_SCHEDULE,
  validateStart,
} from "@/domain/schedule";
import { localDateKey } from "@/domain/timezone";
import { normalizePhone } from "@/shared/phone";
import type { Appointment, AttendanceStatus } from "@/shared/types";

/**
 * Store en memoria del MODO DEMO local.
 *
 * Reproduce las mismas reglas que el backend real (lambda/src/booking/core.ts
 * + repository): validación de servicio, rejilla de 10 min, horario del
 * salón, no reservar en el pasado, bloqueo de solapes, idempotencia y
 * asistencia solo en citas pasadas. Los datos viven en memoria y se pierden
 * al reiniciar el servidor de desarrollo: NO es la fuente de verdad real
 * (esa es DynamoDB).
 */

export type DemoFailureCode =
  | "validation_error"
  | "invalid_service"
  | "invalid_start"
  | "slot_unavailable"
  | "not_found"
  | "conflict"
  | "storage_error"
  | "phone_required"
  | "phone_mismatch"
  | "policy_lead_time"
  | "cancelled_appointment"
  | "not_past";

export interface DemoFailure {
  code: DemoFailureCode;
  message: string;
  /** Siempre false: nada sin guardar se presenta como confirmado. */
  confirmed: false;
}

export type DemoOutcome<T> =
  | { ok: true; value: T }
  | { ok: false; failure: DemoFailure };

function fail<T>(code: DemoFailureCode, message: string): DemoOutcome<T> {
  return { ok: false, failure: { code, message, confirmed: false } };
}

const START_MESSAGES: Record<string, string> = {
  invalid_time: "La fecha de inicio no es válida.",
  grid_misaligned: "Las citas comienzan en intervalos de 10 minutos.",
  closed: "El salón está cerrado ese día.",
  outside_opening_hours: "Esa hora está fuera del horario de apertura.",
  in_the_past: "No se pueden reservar citas en el pasado.",
};

/** Política ficticia de cambios: al menos 12 horas de antelación. */
const CANCEL_LEAD_MS = 12 * 3600 * 1000;

interface DemoState {
  appointments: Map<string, Appointment>;
  /** Clave de idempotencia → id de la cita (reintentos seguros). */
  idempotency: Map<string, string>;
}

function state(): DemoState {
  const key = "__destellosDemoStore";
  const global = globalThis as Record<string, unknown>;
  if (!global[key]) {
    global[key] = { appointments: new Map(), idempotency: new Map() };
  }
  return global[key] as DemoState;
}

/** Reinicia el store (solo para pruebas). */
export function resetDemoStore(): void {
  const global = globalThis as Record<string, unknown>;
  global["__destellosDemoStore"] = {
    appointments: new Map(),
    idempotency: new Map(),
  };
}

// ------------------------------------------------------------------ lecturas

export function getAppointment(id: string): Appointment | null {
  return state().appointments.get(id) ?? null;
}

function localDateOf(startAtIso: string): string {
  return localDateKey(new Date(startAtIso), SALON_SCHEDULE.timezone);
}

/** Claves "SLOT#fecha#HH:MM" ocupadas por citas confirmadas. */
function claimedSlotKeys(excludeId?: string): Set<string> {
  const claimed = new Set<string>();
  for (const appointment of state().appointments.values()) {
    if (appointment.status !== "confirmed") continue;
    if (excludeId && appointment.id === excludeId) continue;
    for (const key of occupancySlotKeys(
      appointment.startAt,
      appointment.durationMinutes,
    )) {
      claimed.add(key);
    }
  }
  return claimed;
}

/** Horas "HH:MM" ya ocupadas en una fecha local (para disponibilidad). */
function claimedTimesOf(dateKey: string): Set<string> {
  const times = new Set<string>();
  for (const appointment of state().appointments.values()) {
    if (appointment.status !== "confirmed") continue;
    if (localDateOf(appointment.startAt) !== dateKey) continue;
    for (const key of occupancySlotKeys(
      appointment.startAt,
      appointment.durationMinutes,
    )) {
      const time = key.split("#")[2];
      if (time) times.add(time);
    }
  }
  return times;
}

/** Citas de un rango de fechas locales, ordenadas por inicio. */
export function listAppointments(fromDateKey: string, toDateKey: string): Appointment[] {
  const from = Date.parse(`${fromDateKey}T00:00:00Z`);
  const to = Date.parse(`${toDateKey}T00:00:00Z`);
  if (Number.isNaN(from) || Number.isNaN(to) || to < from) return [];

  return [...state().appointments.values()]
    .filter((a) => {
      const day = Date.parse(`${localDateOf(a.startAt)}T00:00:00Z`);
      return day >= from && day <= to;
    })
    .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt));
}

// ----------------------------------------------------------- disponibilidad

export interface AvailabilityResult {
  date: string;
  serviceId: string;
  durationMinutes: number;
  slots: Array<{ startAt: string; durationMinutes: number }>;
}

export function getAvailability(params: {
  date: string;
  serviceId: string;
  addonIds: string[];
}): DemoOutcome<AvailabilityResult> {
  const duration = resolveDuration(params.serviceId, params.addonIds);
  if (!duration.ok) return fail("invalid_service", duration.message);

  const candidates = generateStartCandidates(
    params.date,
    duration.totalDurationMinutes,
  );
  if (candidates.length === 0) {
    return {
      ok: true,
      value: {
        date: params.date,
        serviceId: duration.service.id,
        durationMinutes: duration.totalDurationMinutes,
        slots: [],
      },
    };
  }

  const free = filterFreeStarts(
    candidates,
    duration.totalDurationMinutes,
    claimedTimesOf(params.date),
  );
  return {
    ok: true,
    value: {
      date: params.date,
      serviceId: duration.service.id,
      durationMinutes: duration.totalDurationMinutes,
      slots: free.map((startAt) => ({
        startAt,
        durationMinutes: duration.totalDurationMinutes,
      })),
    },
  };
}

// ---------------------------------------------------------------------- crear

export interface CreateParams {
  customerName: string;
  customerPhone: string;
  serviceId: string;
  addonIds: string[];
  startAt: string;
  source: "chat" | "manual";
  idempotencyKey: string;
}

export function createAppointment(
  params: CreateParams,
): DemoOutcome<{ appointment: Appointment; replay: boolean }> {
  const existingId = state().idempotency.get(params.idempotencyKey);
  if (existingId) {
    const existing = state().appointments.get(existingId);
    if (existing) return { ok: true, value: { appointment: existing, replay: true } };
  }

  const duration = resolveDuration(params.serviceId, params.addonIds);
  if (!duration.ok) return fail("invalid_service", duration.message);

  const validation = validateStart(params.startAt, duration.totalDurationMinutes);
  if (!validation.valid) {
    return fail(
      "invalid_start",
      START_MESSAGES[validation.reason] ?? "Inicio no válido.",
    );
  }

  const keys = occupancySlotKeys(params.startAt, duration.totalDurationMinutes);
  const claimed = claimedSlotKeys();
  if (keys.some((key) => claimed.has(key))) {
    return fail(
      "slot_unavailable",
      "Ese horario ya no está disponible. Elige otra hora.",
    );
  }

  const now = new Date().toISOString();
  const appointment: Appointment = {
    id: randomUUID(),
    startAt: params.startAt,
    durationMinutes: duration.totalDurationMinutes,
    serviceId: duration.service.id,
    addonIds: duration.addons.map((a) => a.id),
    customerName: params.customerName,
    customerPhone: normalizePhone(params.customerPhone),
    status: "confirmed",
    attendance: "pending",
    source: params.source,
    createdAt: now,
    updatedAt: now,
  };

  state().appointments.set(appointment.id, appointment);
  state().idempotency.set(params.idempotencyKey, appointment.id);
  return { ok: true, value: { appointment, replay: false } };
}

// ------------------------------------------------------------------ modificar

export interface UpdateParams {
  appointmentId: string;
  patch: {
    serviceId?: string;
    addonIds?: string[];
    startAt?: string;
    customerName?: string;
    customerPhone?: string;
  };
}

export function updateAppointment(
  params: UpdateParams,
): DemoOutcome<{ appointment: Appointment }> {
  const previous = getAppointment(params.appointmentId);
  if (!previous) return fail("not_found", "Cita no encontrada.");
  if (previous.status === "cancelled") {
    return fail("cancelled_appointment", "No se puede modificar una cita cancelada.");
  }

  const next: Appointment = {
    ...previous,
    serviceId: params.patch.serviceId ?? previous.serviceId,
    addonIds: params.patch.addonIds ?? previous.addonIds,
    startAt: params.patch.startAt ?? previous.startAt,
    customerName: params.patch.customerName ?? previous.customerName,
    customerPhone: params.patch.customerPhone
      ? normalizePhone(params.patch.customerPhone)
      : previous.customerPhone,
    updatedAt: new Date().toISOString(),
  };
  if (params.patch.startAt && params.patch.startAt !== previous.startAt) {
    next.attendance = "pending";
  }

  const duration = resolveDuration(next.serviceId, next.addonIds);
  if (!duration.ok) return fail("invalid_service", duration.message);
  next.durationMinutes = duration.totalDurationMinutes;

  const validation = validateStart(next.startAt, next.durationMinutes);
  if (!validation.valid) {
    return fail(
      "invalid_start",
      START_MESSAGES[validation.reason] ?? "Inicio no válido.",
    );
  }

  // Revalidación de solapes excluyendo la propia cita.
  const keys = occupancySlotKeys(next.startAt, next.durationMinutes);
  const claimed = claimedSlotKeys(previous.id);
  if (keys.some((key) => claimed.has(key))) {
    return fail(
      "slot_unavailable",
      "Ese horario ya no está disponible. Elige otra hora.",
    );
  }

  state().appointments.set(next.id, next);
  return { ok: true, value: { appointment: next } };
}

// ------------------------------------------------------------------- cancelar

export interface CancelOutcome {
  appointment: Appointment;
  alreadyCancelled: boolean;
}

export function cancelAppointment(
  appointmentId: string,
): DemoOutcome<CancelOutcome> {
  const appointment = getAppointment(appointmentId);
  if (!appointment) return fail("not_found", "Cita no encontrada.");
  if (appointment.status === "cancelled") {
    return { ok: true, value: { appointment, alreadyCancelled: true } };
  }

  const updated: Appointment = {
    ...appointment,
    status: "cancelled",
    updatedAt: new Date().toISOString(),
  };
  state().appointments.set(updated.id, updated);
  return { ok: true, value: { appointment: updated, alreadyCancelled: false } };
}

/**
 * Verificación de política para operaciones iniciadas desde el chat:
 * teléfono que identifica la reserva y al menos 12 horas de antelación.
 */
export function checkChatPolicy(
  appointment: Appointment,
  customerPhone: string | undefined,
): DemoFailure | null {
  if (!customerPhone) {
    return {
      code: "phone_required",
      message: "Necesito el teléfono con el que se hizo la reserva.",
      confirmed: false,
    };
  }
  if (normalizePhone(customerPhone) !== appointment.customerPhone) {
    return {
      code: "phone_mismatch",
      message: "El teléfono no coincide con el de la reserva.",
      confirmed: false,
    };
  }
  if (Date.parse(appointment.startAt) - Date.now() < CANCEL_LEAD_MS) {
    return {
      code: "policy_lead_time",
      message:
        "Faltan menos de 12 horas: los cambios y cancelaciones tardíos los aprueba la dueña.",
      confirmed: false,
    };
  }
  return null;
}

// ------------------------------------------------------------------ asistencia

export function setAttendance(
  appointmentId: string,
  attendance: AttendanceStatus,
): DemoOutcome<Appointment> {
  const appointment = getAppointment(appointmentId);
  if (!appointment) return fail("not_found", "Cita no encontrada.");

  const updated: Appointment = {
    ...appointment,
    attendance,
    updatedAt: new Date().toISOString(),
  };
  state().appointments.set(updated.id, updated);
  return { ok: true, value: updated };
}

/** ¿Terminó la cita? (regla del piloto: asistencia solo en citas pasadas). */
export function hasEnded(appointment: Appointment, now: Date = new Date()): boolean {
  return (
    Date.parse(appointment.startAt) + appointment.durationMinutes * 60000 <
    now.getTime()
  );
}

/** Fechas locales siguientes a hoy, para listar próximas citas del chat. */
export function upcomingDateRange(days = 30): { from: string; to: string } {
  const today = localDateKey(new Date(), SALON_SCHEDULE.timezone);
  return { from: today, to: addDaysToDateKey(today, days) };
}
