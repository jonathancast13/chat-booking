import { attendanceSchema } from "@/shared/schemas";
import { getAppointment, hasEnded, setAttendance } from "@/demo/store";
import {
  bookingFailureResponse,
  demoGuard,
  isResponse,
  json,
  parseBody,
  validationError,
} from "@/demo/http";

/**
 * PUT /api/appointments/{id}/attendance — registro de asistencia.
 * Regla del piloto: solo se registra asistencia de citas ya terminadas.
 */

type Params = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Params): Promise<Response> {
  const guard = demoGuard();
  if (guard) return guard;

  const { id } = await params;
  const body = await parseBody<Record<string, unknown>>(request);
  if (isResponse(body)) return body;

  const parsed = attendanceSchema.safeParse({ ...body, appointmentId: id });
  if (!parsed.success) return validationError(parsed.error);

  const appointment = getAppointment(id);
  if (!appointment) {
    return bookingFailureResponse({
      code: "not_found",
      message: "Cita no encontrada.",
      confirmed: false,
    });
  }
  if (!hasEnded(appointment)) {
    return json(400, {
      error: "not_past",
      message: "Solo se registra asistencia de citas ya terminadas.",
    });
  }

  const result = setAttendance(id, parsed.data.attendance);
  if (!result.ok) return bookingFailureResponse(result.failure);

  return json(200, { appointment: result.value });
}
