import { connection } from "next/server";
import { availabilityQuerySchema } from "@/shared/schemas";
import { getAvailability } from "@/demo/store";
import {
  bookingFailureResponse,
  demoGuard,
  json,
  validationError,
} from "@/demo/http";

/**
 * GET /api/availability — huecos libres (espejo de la ruta real).
 * La disponibilidad sale del store demo, que aplica las mismas reglas de
 * rejilla, horario y solapes que la agenda real.
 */
export async function GET(request: Request): Promise<Response> {
  await connection();
  const guard = demoGuard();
  if (guard) return guard;

  const url = new URL(request.url);
  const addonIds = (url.searchParams.get("addonIds") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const parsed = availabilityQuerySchema.safeParse({
    date: url.searchParams.get("date") ?? undefined,
    serviceId: url.searchParams.get("serviceId") ?? undefined,
    addonIds,
  });
  if (!parsed.success) return validationError(parsed.error);

  const result = getAvailability(parsed.data);
  if (!result.ok) return bookingFailureResponse(result.failure);

  return json(200, result.value);
}
