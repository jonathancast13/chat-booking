import { SALON_SCHEDULE, addDaysToDateKey } from "@/domain/schedule";
import { localDateKey } from "@/domain/timezone";
import type { Appointment } from "@/shared/types";
import { json, type HttpEventV2, type HttpResult } from "../http";
import { logInfo, metric } from "../logger";
import { listAppointments } from "../repository/db";

/**
 * GET /metrics?days=N (solo panel, JWT de Cognito en API Gateway).
 *
 * Agregados de la agenda leídos de DynamoDB (GSI1 por día) para el piloto.
 * Los datos de interacción del chat (inicios, finalizaciones, errores,
 * elegibilidad) salen de las métricas EMF ya emitidas: ver docs/metrics.md.
 *
 * Reglas del piloto:
 * - La asistencia solo se calcula sobre citas YA terminadas (se excluyen las
 *   futuras) y siempre se informa el tamaño de la muestra.
 * - Sin datos personales en la respuesta ni en los logs.
 */

/** Agrupación pura (testeable sin DynamoDB). */
export function aggregateMetrics(
  appointments: Appointment[],
  now: number,
): Record<string, unknown> {
  const byService: Record<string, number> = {};
  const bySource: Record<string, number> = {};
  const byMonth: Record<string, number> = {};
  let confirmed = 0;
  let cancelled = 0;
  let modified = 0;
  let pastSample = 0;
  let attended = 0;
  let noShow = 0;
  let pendingAttendance = 0;

  for (const a of appointments) {
    byService[a.serviceId] = (byService[a.serviceId] ?? 0) + 1;
    bySource[a.source] = (bySource[a.source] ?? 0) + 1;
    const month = a.startAt.slice(0, 7);
    byMonth[month] = (byMonth[month] ?? 0) + 1;

    if (a.status === "cancelled") cancelled += 1;
    else confirmed += 1;

    // Proxy documentado de "modificada": updatedAt alejado de createdAt.
    if (Date.parse(a.updatedAt) - Date.parse(a.createdAt) > 1000) modified += 1;

    // Solo citas terminadas entran en la muestra de asistencia.
    const ended = Date.parse(a.startAt) + a.durationMinutes * 60000 < now;
    if (a.status === "confirmed" && ended) {
      pastSample += 1;
      if (a.attendance === "attended") attended += 1;
      else if (a.attendance === "no_show") noShow += 1;
      else pendingAttendance += 1;
    }
  }

  const rate = (value: number): number | null =>
    pastSample > 0 ? Number((value / pastSample).toFixed(4)) : null;

  return {
    totals: {
      appointments: appointments.length,
      confirmed,
      cancelled,
      modified,
    },
    byService,
    bySource,
    byMonth,
    attendance: {
      // Muestra real: citas confirmadas ya terminadas en la ventana.
      sampleSize: pastSample,
      attended,
      noShow,
      pending: pendingAttendance,
      attendedRate: rate(attended),
      noShowRate: rate(noShow),
      excludesFutureAppointments: true,
    },
    pendingPastAttendance: pendingAttendance,
  };
}

export async function handleMetrics(event: HttpEventV2): Promise<HttpResult> {
  const q = event.queryStringParameters ?? {};
  const requested = Number(q.days ?? 30);
  const days = Number.isFinite(requested)
    ? Math.min(Math.max(Math.trunc(requested), 1), 31)
    : 30;

  const today = localDateKey(new Date(), SALON_SCHEDULE.timezone);
  const from = addDaysToDateKey(today, -(days - 1));

  try {
    const appointments = await listAppointments(from, today);
    const payload = aggregateMetrics(appointments, Date.now());

    metric("MetricsQueries", 1, { operation: "metrics" });
    logInfo("metricas_calculadas", {
      days,
      appointments: appointments.length,
    });

    return json(200, {
      windowDays: days,
      from,
      to: today,
      generatedAt: new Date().toISOString(),
      ...payload,
      note: "Interacción del chat (inicios, confirmaciones, errores): consultar docs/metrics.md (CloudWatch EMF).",
    });
  } catch (error) {
    metric("MetricsQueries", 1, { operation: "metrics", result: "storage_error" });
    logInfo("metricas_error", {
      errorName: (error as { name?: string })?.name ?? "unknown",
    });
    return json(503, {
      error: "storage_error",
      message: "No se pudieron calcular las métricas.",
    });
  }
}
