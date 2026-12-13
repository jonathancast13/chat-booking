import { availabilityQuerySchema } from "@/shared/schemas";
import { getAvailabilityCore } from "../booking/core";
import { json, type HttpEventV2, type HttpResult } from "../http";
import { logInfo, logWarn, metric } from "../logger";
import { bookingFailureResponse, validationError } from "./common";

/**
 * GET /availability?date=YYYY-MM-DD&serviceId=...&addonIds=a,b
 *
 * Consulta pública de huecos libres. La disponibilidad sale de la agenda
 * real de DynamoDB (única fuente de verdad): candidatos de rejilla menos
 * los slots reclamados.
 */
export async function handleAvailability(event: HttpEventV2): Promise<HttpResult> {
  const q = event.queryStringParameters ?? {};
  const addonIds = (q.addonIds ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const parsed = availabilityQuerySchema.safeParse({
    date: q.date,
    serviceId: q.serviceId,
    addonIds,
  });
  if (!parsed.success) {
    metric("AvailabilityErrors", 1, { operation: "availability", kind: "validation" });
    return validationError(parsed.error);
  }

  const result = await getAvailabilityCore(parsed.data);
  if (!result.ok) {
    metric("AvailabilityErrors", 1, {
      operation: "availability",
      kind: result.failure.code,
    });
    if (result.failure.code === "storage_error") {
      logWarn("disponibilidad_no_comprobable", { code: result.failure.code });
    }
    return bookingFailureResponse(result.failure);
  }

  metric("AvailabilityQueries", 1, { operation: "availability" });
  logInfo("consulta_disponibilidad", {
    date: result.value.date,
    serviceId: result.value.serviceId,
    slots: result.value.slots.length,
  });

  return json(200, result.value);
}
