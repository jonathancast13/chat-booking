import type { ZodError } from "zod";
import { json, type HttpResult } from "../http";
import type { BookingFailure, BookingFailureCode } from "../booking/core";

/** Respuesta de error de validación (sin valores personales en los mensajes). */
export function validationError(error: ZodError): HttpResult {
  return json(400, {
    error: "validation_error",
    message: error.issues
      .map((i) => `${i.path.join(".") || "cuerpo"}: ${i.message}`)
      .join("; "),
  });
}

const STATUS_BY_CODE: Record<BookingFailureCode, number> = {
  validation_error: 400,
  invalid_service: 400,
  invalid_start: 400,
  phone_required: 400,
  not_past: 400,
  not_found: 404,
  phone_mismatch: 403,
  slot_unavailable: 409,
  conflict: 409,
  cancelled_appointment: 409,
  policy_lead_time: 409,
  storage_error: 503,
};

/**
 * Reglas 6 y 7 del MVP: nunca se confirma una cita no guardada; cualquier
 * fallo se responde con `confirmed: false`.
 */
export function bookingFailureResponse(failure: BookingFailure): HttpResult {
  const status = STATUS_BY_CODE[failure.code] ?? 500;
  return json(status, {
    error: failure.code,
    message: failure.message,
    confirmed: false,
  });
}
