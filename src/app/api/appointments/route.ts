import { connection } from "next/server";
import { addDaysToDateKey, SALON_SCHEDULE } from "@/domain/schedule";
import { localDateKey } from "@/domain/timezone";
import { createAppointmentSchema, localDateSchema } from "@/shared/schemas";
import { createAppointment, listAppointments } from "@/demo/store";
import {
  bookingFailureResponse,
  demoGuard,
  isResponse,
  json,
  parseBody,
  validationError,
} from "@/demo/http";

/**
 * GET /appointments  — listado de la agenda (panel de la dueña).
 * POST /appointments — creación reutilizada por el chat y por el panel.
 * Espejo de las rutas reales; en modo demo no hay JWT (no hay Cognito).
 */

export async function GET(request: Request): Promise<Response> {
  await connection();
  const guard = demoGuard();
  if (guard) return guard;

  const url = new URL(request.url);
  const today = localDateKey(new Date(), SALON_SCHEDULE.timezone);
  const from = url.searchParams.get("from") ?? today;
  const to = url.searchParams.get("to") ?? addDaysToDateKey(from, 6);

  const dates = localDateSchema.safeParse(from);
  const endDate = localDateSchema.safeParse(to);
  if (!dates.success || !endDate.success) {
    return json(400, {
      error: "validation_error",
      message: "Los parámetros from/to deben ser fechas YYYY-MM-DD.",
    });
  }

  return json(200, { from, to, appointments: listAppointments(from, to) });
}

export async function POST(request: Request): Promise<Response> {
  const guard = demoGuard();
  if (guard) return guard;

  const body = await parseBody<unknown>(request);
  if (isResponse(body)) return body;

  const parsed = createAppointmentSchema.safeParse(body);
  if (!parsed.success) return validationError(parsed.error);

  const result = createAppointment(parsed.data);
  if (!result.ok) return bookingFailureResponse(result.failure);

  return json(result.value.replay ? 200 : 201, {
    appointment: result.value.appointment,
  });
}
