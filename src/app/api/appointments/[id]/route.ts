import { updateAppointmentSchema } from "@/shared/schemas";
import { cancelAppointment, updateAppointment } from "@/demo/store";
import {
  bookingFailureResponse,
  demoGuard,
  isResponse,
  json,
  parseBody,
  validationError,
} from "@/demo/http";

/**
 * PATCH /api/appointments/{id} — modificación (revalida disponibilidad).
 * DELETE /api/appointments/{id} — cancelación (libera los huecos).
 * Espejo de las rutas reales del panel.
 */

type Params = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Params): Promise<Response> {
  const guard = demoGuard();
  if (guard) return guard;

  const { id } = await params;
  const body = await parseBody<Record<string, unknown>>(request);
  if (isResponse(body)) return body;

  const parsed = updateAppointmentSchema.safeParse({ ...body, appointmentId: id });
  if (!parsed.success) return validationError(parsed.error);

  const { appointmentId, idempotencyKey: _ignored, ...patch } = parsed.data;
  void _ignored;

  const result = updateAppointment({ appointmentId, patch });
  if (!result.ok) return bookingFailureResponse(result.failure);

  return json(200, { appointment: result.value.appointment });
}

export async function DELETE(_request: Request, { params }: Params): Promise<Response> {
  const guard = demoGuard();
  if (guard) return guard;

  const { id } = await params;
  const result = cancelAppointment(id);
  if (!result.ok) return bookingFailureResponse(result.failure);

  return json(200, { appointment: result.value.appointment });
}
