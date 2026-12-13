import type { ZodError } from "zod";
import { demoDisabledPayload, isDemoMode } from "./mode";

/**
 * Helpers de las rutas /api/** del modo demo. Replican el contrato HTTP de
 * la API real (lambda/src/http.ts + handlers/common.ts): mismos códigos de
 * estado, mismos campos de error y `confirmed: false` en todo fallo.
 */

export function json(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

/**
 * Las rutas /api/** solo existen en modo demo (la API real vive en API
 * Gateway). Con el modo desactivado se responde 503 para que no haya dos
 * fuentes de verdad.
 */
export function demoGuard(): Response | null {
  if (isDemoMode()) return null;
  const { status, payload } = demoDisabledPayload();
  return json(status, payload);
}

/** Cuerpo JSON de la petición; devuelve 400 si no es JSON válido. */
export async function parseBody<T>(request: Request): Promise<T | Response> {
  try {
    const text = await request.text();
    if (!text) {
      return json(400, {
        error: "bad_request",
        message: "Falta el cuerpo de la petición.",
      });
    }
    return JSON.parse(text) as T;
  } catch {
    return json(400, { error: "bad_request", message: "El cuerpo no es JSON válido." });
  }
}

export function isResponse(value: unknown): value is Response {
  return value instanceof Response;
}

/** Respuesta de error de validación (sin valores personales en el mensaje). */
export function validationError(error: ZodError): Response {
  return json(400, {
    error: "validation_error",
    message: error.issues
      .map((i) => `${i.path.join(".") || "cuerpo"}: ${i.message}`)
      .join("; "),
  });
}

const STATUS_BY_CODE: Record<string, number> = {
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

/** Regla del MVP: cualquier fallo se responde con `confirmed: false`. */
export function bookingFailureResponse(failure: {
  code: string;
  message: string;
  confirmed: false;
}): Response {
  const status = STATUS_BY_CODE[failure.code] ?? 500;
  return json(status, {
    error: failure.code,
    message: failure.message,
    confirmed: false,
  });
}
