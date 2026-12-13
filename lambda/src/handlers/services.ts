import {
  APPOINTMENT_MARGIN_MINUTES,
  CANCEL_MIN_LEAD_HOURS,
  SALON_ADDRESS,
  SALON_NAME,
  SALON_PHONE,
  SALON_TIMEZONE,
  SERVICES,
} from "@/shared/config/salon";
import { json, type HttpResult } from "../http";
import { logInfo, metric } from "../logger";

/** Catálogo público de servicios y datos básicos del salón (sin agenda). */
export async function handleListServices(): Promise<HttpResult> {
  metric("ServicesQueries", 1, { operation: "list_services" });
  logInfo("consulta_servicios");
  return json(200, {
    salon: {
      name: SALON_NAME,
      address: SALON_ADDRESS,
      phone: SALON_PHONE,
      timezone: SALON_TIMEZONE,
      marginMinutes: APPOINTMENT_MARGIN_MINUTES,
      cancelLeadHours: CANCEL_MIN_LEAD_HOURS,
      fictitiousConfig: true,
    },
    services: SERVICES,
  });
}
