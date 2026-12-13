import { handleAvailability } from "./handlers/availability";
import {
  handleCancelAppointment,
  handleCreateAppointment,
  handleListAppointments,
  handleSetAttendance,
  handleUpdateAppointment,
} from "./handlers/appointments";
import { handleListServices } from "./handlers/services";
import { handleMetrics } from "./handlers/metrics";
import { HttpError, json, type HttpEventV2, type HttpResult } from "./http";
import { logError } from "./logger";

/**
 * Router de la API (servicios, disponibilidad y panel privado).
 *
 * - Rutas públicas: /services, /availability (chat y panel).
 * - Rutas del panel (/appointments, /attendance, /metrics): protegidas por el
 *   JWT authorizer de Cognito configurado en API Gateway (autorización en el
 *   servidor; el navegador nunca accede a DynamoDB).
 */

type Handler = (event: HttpEventV2) => Promise<HttpResult>;

interface Route {
  method: string;
  pattern: RegExp;
  handler: Handler;
}

const routes: Route[] = [
  // Públicas
  { method: "GET", pattern: /^\/services$/, handler: handleListServices },
  { method: "GET", pattern: /^\/availability$/, handler: handleAvailability },
  // Panel privado (JWT de Cognito en API Gateway)
  { method: "GET", pattern: /^\/appointments$/, handler: handleListAppointments },
  { method: "POST", pattern: /^\/appointments$/, handler: handleCreateAppointment },
  { method: "PATCH", pattern: /^\/appointments\/[^/]+$/, handler: handleUpdateAppointment },
  { method: "DELETE", pattern: /^\/appointments\/[^/]+$/, handler: handleCancelAppointment },
  { method: "PUT", pattern: /^\/appointments\/[^/]+\/attendance$/, handler: handleSetAttendance },
  // Métricas del piloto (agregados de la agenda; ver docs/metrics.md)
  { method: "GET", pattern: /^\/metrics$/, handler: handleMetrics },
];

export async function handler(event: HttpEventV2): Promise<HttpResult> {
  const method = event.requestContext?.http?.method ?? "";
  const path = event.rawPath ?? "";

  const route = routes.find((r) => r.method === method && r.pattern.test(path));
  if (!route) {
    return json(404, { error: "not_found", message: `Ruta no encontrada: ${method} ${path}` });
  }

  try {
    return await route.handler(event);
  } catch (error) {
    if (error instanceof HttpError) {
      return json(error.statusCode, { error: error.code, message: error.message });
    }
    // Error inesperado: sin datos personales en el registro.
    logError("error_no_controlado", {
      route: `${method} ${path.replace(/\/[^/]+$/, "/:id")}`,
      errorName: (error as { name?: string })?.name ?? "unknown",
    });
    return json(500, {
      error: "internal_error",
      message: "Error interno. La operación NO se completó.",
      confirmed: false,
    });
  }
}
