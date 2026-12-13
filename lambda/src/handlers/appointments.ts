import { addDaysToDateKey, SALON_SCHEDULE } from "@/domain/schedule";
import { localDateKey } from "@/domain/timezone";
import {
  attendanceSchema,
  createAppointmentSchema,
  localDateSchema,
  updateAppointmentSchema,
} from "@/shared/schemas";
import {
  cancelReservationCore,
  createReservationCore,
  updateReservationCore,
} from "../booking/core";
import { json, parseBody, type HttpEventV2, type HttpResult } from "../http";
import { logInfo, metric } from "../logger";
import { getAppointment, listAppointments, setAttendance } from "../repository/db";
import { bookingFailureResponse, validationError } from "./common";

function pathId(event: HttpEventV2): string | undefined {
  return event.pathParameters?.id;
}

function missingId(): HttpResult {
  return json(400, { error: "bad_request", message: "Falta el id de la cita." });
}

function resultMetric(
  operation: string,
  result: string,
  extra: Record<string, string> = {},
) {
  metric("Operations", 1, { operation, result, ...extra });
}

// -------------------------------------------------------------------- listar

/** GET /appointments?from=YYYY-MM-DD&to=YYYY-MM-DD (panel de la dueña). */
export async function handleListAppointments(event: HttpEventV2): Promise<HttpResult> {
  const q = event.queryStringParameters ?? {};
  const today = localDateKey(new Date(), SALON_SCHEDULE.timezone);
  const from = q.from ?? today;
  const to = q.to ?? addDaysToDateKey(from, 6);

  const dates = localDateSchema.safeParse(from);
  const endDate = localDateSchema.safeParse(to);
  if (!dates.success || !endDate.success) {
    return json(400, {
      error: "validation_error",
      message: "Los parámetros from/to deben ser fechas YYYY-MM-DD.",
    });
  }

  try {
    const appointments = await listAppointments(from, to);
    resultMetric("list_appointments", "ok");
    return json(200, { from, to, appointments });
  } catch (error) {
    resultMetric("list_appointments", "storage_error");
    logInfo("listado_citas_error", {
      errorName: (error as { name?: string })?.name ?? "unknown",
    });
    return json(503, { error: "storage_error", message: "No se pudo leer la agenda." });
  }
}

// -------------------------------------------------------------------- crear

/** POST /appointments — reutilizado por el chat (source=chat) y el panel. */
export async function handleCreateAppointment(event: HttpEventV2): Promise<HttpResult> {
  const parsed = createAppointmentSchema.safeParse(parseBody(event));
  if (!parsed.success) {
    resultMetric("create_appointment", "validation_error");
    return validationError(parsed.error);
  }
  const input = parsed.data;

  const result = await createReservationCore({ ...input, source: input.source });
  if (!result.ok) {
    resultMetric("create_appointment", result.failure.code, { source: input.source });
    return bookingFailureResponse(result.failure);
  }

  // Solo se llega aquí si la cita quedó guardada en DynamoDB.
  resultMetric("create_appointment", result.value.replay ? "replay" : "ok", {
    source: input.source,
  });
  logInfo("cita_creada", {
    appointmentId: result.value.appointment.id,
    serviceId: result.value.appointment.serviceId,
    source: result.value.appointment.source,
    replay: result.value.replay,
    // Sin nombre ni teléfono: regla de minimización de datos personales.
  });

  return json(result.value.replay ? 200 : 201, { appointment: result.value.appointment });
}

// ---------------------------------------------------------------- modificar

/** PATCH /appointments/{id} — revalida disponibilidad antes de guardar. */
export async function handleUpdateAppointment(event: HttpEventV2): Promise<HttpResult> {
  const id = pathId(event);
  if (!id) return missingId();
  const parsed = updateAppointmentSchema.safeParse({
    ...parseBody<Record<string, unknown>>(event),
    appointmentId: id,
  });
  if (!parsed.success) {
    resultMetric("update_appointment", "validation_error");
    return validationError(parsed.error);
  }
  const { appointmentId, idempotencyKey: _ignored, ...patch } = parsed.data;
  void _ignored;

  const result = await updateReservationCore({
    appointmentId,
    actor: "panel",
    patch,
  });
  if (!result.ok) {
    resultMetric("update_appointment", result.failure.code);
    return bookingFailureResponse(result.failure);
  }

  resultMetric("update_appointment", "ok");
  logInfo("cita_modificada", {
    appointmentId,
    serviceId: result.value.appointment.serviceId,
  });
  return json(200, { appointment: result.value.appointment });
}

// ---------------------------------------------------------------- cancelar

/** DELETE /appointments/{id} — libera los slots en la misma transacción. */
export async function handleCancelAppointment(event: HttpEventV2): Promise<HttpResult> {
  const id = pathId(event);
  if (!id) return missingId();

  const result = await cancelReservationCore({ appointmentId: id, actor: "panel" });
  if (!result.ok) {
    resultMetric("cancel_appointment", result.failure.code);
    return bookingFailureResponse(result.failure);
  }

  resultMetric("cancel_appointment", result.value.alreadyCancelled ? "replay" : "ok");
  logInfo("cita_cancelada", {
    appointmentId: id,
    replay: result.value.alreadyCancelled,
  });
  return json(200, { appointment: result.value.appointment });
}

// ---------------------------------------------------------------- asistencia

/** PUT /appointments/{id}/attendance — solo citas terminadas. */
export async function handleSetAttendance(event: HttpEventV2): Promise<HttpResult> {
  const id = pathId(event);
  if (!id) return missingId();
  const parsed = attendanceSchema.safeParse({
    ...parseBody<Record<string, unknown>>(event),
    appointmentId: id,
  });
  if (!parsed.success) {
    resultMetric("set_attendance", "validation_error");
    return validationError(parsed.error);
  }

  const appointment = await getAppointment(id);
  if (!appointment) {
    resultMetric("set_attendance", "not_found");
    return bookingFailureResponse({
      code: "not_found",
      message: "Cita no encontrada.",
      confirmed: false,
    });
  }

  const endMs =
    Date.parse(appointment.startAt) + appointment.durationMinutes * 60000;
  if (endMs >= Date.now()) {
    // Excluir citas futuras de las métricas de asistencia (regla del piloto).
    resultMetric("set_attendance", "not_past");
    return json(400, {
      error: "not_past",
      message: "Solo se registra asistencia de citas ya terminadas.",
    });
  }

  const result = await setAttendance(id, parsed.data.attendance);
  if (!result.ok) {
    resultMetric("set_attendance", result.failure);
    return bookingFailureResponse({
      code: result.failure,
      message:
        result.failure === "storage_error"
          ? "No se pudo guardar la asistencia."
          : "Cita no encontrada.",
      confirmed: false,
    });
  }

  resultMetric("set_attendance", "ok", { attendance: parsed.data.attendance });
  logInfo("asistencia_registrada", {
    appointmentId: id,
    attendance: parsed.data.attendance,
  });
  return json(200, { appointment: result.value });
}
