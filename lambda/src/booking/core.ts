import { randomUUID } from "node:crypto";
import { resolveDuration } from "@/domain/booking";
import { filterFreeStarts } from "@/domain/availability";
import {
  addDaysToDateKey,
  generateStartCandidates,
  validateStart,
} from "@/domain/schedule";
import { localDateKey } from "@/domain/timezone";
import { SALON_TIMEZONE } from "@/shared/config/salon";
import type { Appointment, AvailabilitySlot } from "@/shared/types";
import { normalizePhone } from "@/shared/phone";
import * as repo from "../repository/db";

/**
 * Núcleo de reservas compartido por la API del panel y las herramientas del
 * chat. Toda operación pasa por aquí: validación, revalidación de
 * disponibilidad y escritura atómica. Un resultado solo es "confirmado" si
 * la cita quedó guardada en DynamoDB.
 */

export type BookingFailureCode =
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

export interface BookingFailure {
  code: BookingFailureCode;
  message: string;
  /** Siempre false: nada sin guardar se presenta como confirmado. */
  confirmed: false;
}

export type BookingOutcome<T> =
  | { ok: true; value: T }
  | { ok: false; failure: BookingFailure };

function fail<T>(code: BookingFailureCode, message: string): BookingOutcome<T> {
  return { ok: false, failure: { code, message, confirmed: false } };
}

const START_MESSAGES: Record<string, string> = {
  invalid_time: "La fecha de inicio no es válida.",
  grid_misaligned: "Las citas comienzan en intervalos de 10 minutos.",
  closed: "El salón está cerrado ese día.",
  outside_opening_hours: "Esa hora está fuera del horario de apertura.",
  in_the_past: "No se pueden reservar citas en el pasado.",
};

const REPO_MESSAGES: Record<repo.RepoFailure, string> = {
  slot_unavailable: "Ese horario ya no está disponible. Elige otra hora.",
  conflict: "La cita cambió mientras la modificabas; vuelve a intentarlo.",
  not_found: "Cita no encontrada.",
  storage_error:
    "No se pudo comprobar ni guardar la cita: NO está confirmada. Inténtalo de nuevo.",
};

function fromRepoFailure<T>(failure: repo.RepoFailure): BookingOutcome<T> {
  return fail(failure, REPO_MESSAGES[failure]);
}

/** Quién ejecuta la operación: el panel (dueña) o el chat (cliente). */
export type Actor = "panel" | "chat";

/** Política ficticia de cambios: al menos 12 horas de antelación. */
const CANCEL_LEAD_MS = 12 * 3600 * 1000;

/**
 * Verificaciones adicionales para operaciones iniciadas desde el chat:
 * teléfono que identifica la reserva y política de antelación (12 h).
 */
function checkChatPolicy(
  appointment: Appointment,
  actor: Actor,
  customerPhone: string | undefined,
): BookingFailure | null {
  if (actor !== "chat") return null;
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
  const leadMs = Date.parse(appointment.startAt) - Date.now();
  if (leadMs < CANCEL_LEAD_MS) {
    return {
      code: "policy_lead_time",
      message:
        "Faltan menos de 12 horas: los cambios y cancelaciones tardíos los aprueba la dueña.",
      confirmed: false,
    };
  }
  return null;
}

// --------------------------------------------------------------- disponibilidad

export interface AvailabilityResult {
  date: string;
  serviceId: string;
  durationMinutes: number;
  slots: AvailabilitySlot[];
}

export async function getAvailabilityCore(params: {
  date: string;
  serviceId: string;
  addonIds: string[];
}): Promise<BookingOutcome<AvailabilityResult>> {
  const duration = resolveDuration(params.serviceId, params.addonIds);
  if (!duration.ok) return fail("invalid_service", duration.message);

  const candidates = generateStartCandidates(params.date, duration.totalDurationMinutes);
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

  try {
    const claimed = await repo.queryClaimedSlotTimes(params.date);
    const free = filterFreeStarts(candidates, duration.totalDurationMinutes, claimed);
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
  } catch {
    // Sin comprobación fiable no se ofrece ningún hueco.
    return fail(
      "storage_error",
      "No se pudo comprobar la disponibilidad. Inténtalo de nuevo.",
    );
  }
}

// ----------------------------------------------------- buscar citas por teléfono

/** Resumen de una cita futura para que el cliente la elija (sin datos de más). */
export interface UpcomingAppointmentSummary {
  appointmentId: string;
  /** Fecha local YYYY-MM-DD en la zona del salón. */
  date: string;
  /** Hora local "HH:MM" en la zona del salón. */
  time: string;
  startAt: string;
  serviceId: string;
  durationMinutes: number;
  /** true = quedan menos de 12 h: los cambios los aprueba la dueña. */
  withinLeadTime: boolean;
}

function timeLabelOf(iso: string): string {
  return new Intl.DateTimeFormat("es-ES", {
    timeZone: SALON_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

/**
 * Localiza las citas futuras de un teléfono (solo lectura): las que usa el
 * asistente para cancelar o modificar. Solo citas confirmadas y por venir;
 * marca las que quedan dentro de la política de 12 h. Nunca se registran
 * datos personales en logs.
 */
export async function findUpcomingByPhoneCore(params: {
  customerPhone: string;
  /** Instante "ahora" inyectable para tests; por defecto, el reloj real. */
  nowMs?: number;
}): Promise<BookingOutcome<{ appointments: UpcomingAppointmentSummary[] }>> {
  const now = params.nowMs ?? Date.now();
  const phone = normalizePhone(params.customerPhone);
  const from = localDateKey(new Date(now), SALON_TIMEZONE);
  const to = addDaysToDateKey(from, 60);
  try {
    const all = await repo.listAppointments(from, to);
    const appointments = all
      .filter(
        (a) =>
          a.status === "confirmed" &&
          a.customerPhone === phone &&
          Date.parse(a.startAt) > now,
      )
      .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt))
      .map((a) => ({
        appointmentId: a.id,
        date: localDateKey(new Date(a.startAt), SALON_TIMEZONE),
        time: timeLabelOf(a.startAt),
        startAt: a.startAt,
        serviceId: a.serviceId,
        durationMinutes: a.durationMinutes,
        withinLeadTime: Date.parse(a.startAt) - now < CANCEL_LEAD_MS,
      }));
    return { ok: true, value: { appointments } };
  } catch {
    // Sin comprobación fiable no se ofrece ninguna cita.
    return fail(
      "storage_error",
      "No se pudo consultar las citas. Inténtalo de nuevo.",
    );
  }
}

// ---------------------------------------------------------------------- crear

export interface CreateReservationParams {
  customerName: string;
  customerPhone: string;
  serviceId: string;
  addonIds: string[];
  startAt: string;
  source: "chat" | "manual";
  idempotencyKey: string;
}

export async function createReservationCore(
  params: CreateReservationParams,
): Promise<BookingOutcome<{ appointment: Appointment; replay: boolean }>> {
  const duration = resolveDuration(params.serviceId, params.addonIds);
  if (!duration.ok) return fail("invalid_service", duration.message);

  const validation = validateStart(params.startAt, duration.totalDurationMinutes);
  if (!validation.valid) {
    return fail(
      "invalid_start",
      START_MESSAGES[validation.reason] ?? "Inicio no válido.",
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

  const result = await repo.createAppointment(appointment, params.idempotencyKey);
  if (!result.ok) return fromRepoFailure(result.failure);
  return { ok: true, value: result.value };
}

// ------------------------------------------------------------------ modificar

export interface UpdateReservationParams {
  appointmentId: string;
  actor: Actor;
  /** Requerido para el chat: identifica la reserva. */
  customerPhone?: string;
  patch: {
    serviceId?: string;
    addonIds?: string[];
    startAt?: string;
    customerName?: string;
    customerPhone?: string;
  };
}

export async function updateReservationCore(
  params: UpdateReservationParams,
): Promise<BookingOutcome<{ appointment: Appointment }>> {
  const previous = await repo.getAppointment(params.appointmentId);
  if (!previous) return fail("not_found", "Cita no encontrada.");
  if (previous.status === "cancelled") {
    return fail("cancelled_appointment", "No se puede modificar una cita cancelada.");
  }

  const policyError = checkChatPolicy(previous, params.actor, params.customerPhone);
  if (policyError) return { ok: false, failure: policyError };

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
  // Si cambia el inicio, la asistencia vuelve a pendiente.
  if (params.patch.startAt && params.patch.startAt !== previous.startAt) {
    next.attendance = "pending";
  }

  const duration = resolveDuration(next.serviceId, next.addonIds);
  if (!duration.ok) return fail("invalid_service", duration.message);
  next.durationMinutes = duration.totalDurationMinutes;

  // Revalidación obligatoria antes de guardar: rejilla, horario y no pasado.
  const validation = validateStart(next.startAt, next.durationMinutes);
  if (!validation.valid) {
    return fail(
      "invalid_start",
      START_MESSAGES[validation.reason] ?? "Inicio no válido.",
    );
  }

  const result = await repo.updateAppointment(previous, next);
  if (!result.ok) return fromRepoFailure(result.failure);
  return { ok: true, value: { appointment: result.value } };
}

// ------------------------------------------------------------------- cancelar

export async function cancelReservationCore(params: {
  appointmentId: string;
  actor: Actor;
  customerPhone?: string;
}): Promise<BookingOutcome<{ appointment: Appointment; alreadyCancelled: boolean }>> {
  const appointment = await repo.getAppointment(params.appointmentId);
  if (!appointment) return fail("not_found", "Cita no encontrada.");

  const policyError = checkChatPolicy(
    appointment,
    params.actor,
    params.customerPhone,
  );
  if (policyError) return { ok: false, failure: policyError };

  const result = await repo.cancelAppointment(appointment);
  if (!result.ok) return fromRepoFailure(result.failure);

  const updated =
    (await repo.getAppointment(params.appointmentId)) ??
    ({ ...appointment, status: "cancelled" as const });
  return {
    ok: true,
    value: { appointment: updated, alreadyCancelled: result.value.alreadyCancelled },
  };
}
