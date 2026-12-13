import { connection } from "next/server";
import {
  APPOINTMENT_MARGIN_MINUTES,
  CANCEL_MIN_LEAD_HOURS,
  SALON_ADDRESS,
  SALON_NAME,
  SALON_PHONE,
  SALON_TIMEZONE,
  SERVICES,
} from "@/shared/config/salon";
import { demoGuard, json } from "@/demo/http";

/**
 * GET /api/services — catálogo público (espejo de la ruta real /services).
 * `connection()` obliga a ejecutar la ruta en cada petición: con
 * cacheComponents no se permite `export dynamic = 'force-dynamic'`.
 */
export async function GET(): Promise<Response> {
  await connection();
  const guard = demoGuard();
  if (guard) return guard;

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
