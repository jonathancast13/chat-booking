import type { Tool } from "@aws-sdk/client-bedrock-runtime";
import { z } from "zod";
import { serviceCatalogText } from "@/domain/chat-catalog";
import { addDaysToDateKey } from "@/domain/schedule";
import { localDateKey, weekdayOfLocalDate } from "@/domain/timezone";
import {
  CANCEL_MIN_LEAD_HOURS,
  OPENING_HOURS,
  SERVICES,
  SALON_ADDRESS,
  SALON_NAME,
  SALON_PHONE,
  SALON_TIMEZONE,
  type Weekday,
} from "@/shared/config/salon";
import {
  availabilityQuerySchema,
  createAppointmentSchema,
  phoneSchema,
  serviceIdSchema,
  customerNameSchema,
  isoDateTimeSchema,
} from "@/shared/schemas";
import {
  cancelReservationCore,
  createReservationCore,
  findUpcomingByPhoneCore,
  getAvailabilityCore,
  updateReservationCore,
} from "../booking/core";
import { logInfo, metric } from "../logger";

/**
 * Herramientas del chatbot (Bedrock solo las solicita; la ejecución y la
 * validación son siempre del backend):
 *
 *  - list_services       consultar servicios, horario y fecha actual
 *  - search_availability buscar disponibilidad
 *  - find_appointments   localizar citas futuras por teléfono (solo lectura)
 *  - create_reservation  crear reserva (atómico e idempotente)
 *  - update_reservation  modificar reserva (revalida)
 *  - cancel_reservation  cancelar reserva (libera slots)
 *
 * Bedrock nunca escribe directamente en DynamoDB ni puede inventar
 * disponibilidad: todo pasa por estos ejecutores validados.
 */

export interface ToolContext {
  conversationId: string;
  toolUseId: string;
}

/** Entrada de create_reservation: sin idempotencyKey ni source (los pone el backend). */
const createToolSchema = createAppointmentSchema.omit({
  idempotencyKey: true,
  source: true,
});

const updateToolSchema = z.object({
  appointmentId: z.string().min(1).max(64),
  customerPhone: phoneSchema,
  serviceId: serviceIdSchema.optional(),
  addonIds: z.array(serviceIdSchema).max(3).optional(),
  startAt: isoDateTimeSchema.optional(),
  customerName: customerNameSchema.optional(),
});

const cancelToolSchema = z.object({
  appointmentId: z.string().min(1).max(64),
  customerPhone: phoneSchema,
});

const findToolSchema = z.object({
  customerPhone: phoneSchema,
});

/** Nombres de los días en español para la fecha actual del asistente. */
const WEEKDAY_ES: Record<Weekday, string> = {
  mon: "lunes",
  tue: "martes",
  wed: "miércoles",
  thu: "jueves",
  fri: "viernes",
  sat: "sábado",
  sun: "domingo",
};

/** Próximos días: fecha, día de la semana y horario (null = cerrado). */
function nextDaysInfo(today: string, count: number) {
  const days = [];
  for (let i = 0; i < count; i++) {
    const date = addDaysToDateKey(today, i);
    const weekday = weekdayOfLocalDate(date, SALON_TIMEZONE);
    const opening = OPENING_HOURS[weekday];
    days.push({
      date,
      weekday: WEEKDAY_ES[weekday],
      open: opening ? `${opening.open}–${opening.close}` : null,
    });
  }
  return days;
}

/** JSON apto para los esquemas de herramientas de Bedrock (tipo recursive). */
type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

interface ToolSpec {
  name: string;
  description: string;
  inputSchema: { json: Json };
}

export const TOOL_SPECS: ToolSpec[] = [
  {
    name: "list_services",
    description:
      "Devuelve los servicios del salón (duración), el horario, la política de cambios, los datos de contacto y la fecha y hora actuales en Madrid. Úsala cuando pregunten por servicios, precios, horarios o cómo llegar.",
    inputSchema: { json: { type: "object", properties: {}, additionalProperties: false } },
  },
  {
    name: "search_availability",
    description:
      "Busca huecos libres reales de la agenda para un servicio en una fecha (YYYY-MM-DD). Devuelve inicios disponibles en hora local de Madrid. Úsala siempre que pregunten por disponibilidad; nunca inventes horarios.",
    inputSchema: {
      json: {
        type: "object",
        properties: {
          date: { type: "string", description: "Fecha local YYYY-MM-DD" },
          serviceId: { type: "string", description: "Identificador del servicio base" },
          addonIds: {
            type: "array",
            items: { type: "string" },
            description: "Complementos opcionales, p. ej. nail art",
          },
        },
        required: ["date", "serviceId"],
        additionalProperties: false,
      },
    },
  },
  {
    name: "find_appointments",
    description:
      "Localiza las citas futuras de un cliente por el teléfono con el que reservó (solo lectura). Úsala SIEMPRE antes de cancelar o modificar: devuelve el appointmentId, la fecha, la hora, el servicio y si quedan menos de 12 horas (entonces los cambios los aprueba la dueña). Nunca inventes un appointmentId.",
    inputSchema: {
      json: {
        type: "object",
        properties: {
          customerPhone: {
            type: "string",
            description: "Teléfono con el que se hizo la reserva",
          },
        },
        required: ["customerPhone"],
        additionalProperties: false,
      },
    },
  },
  {
    name: "create_reservation",
    description:
      "Crea una cita tras comprobar la disponibilidad. Solo pide al cliente nombre y teléfono. Devuelve status 'confirmed' SOLO si la cita quedó guardada; si falla, status 'error' y el motivo (entonces NO está confirmada).",
    inputSchema: {
      json: {
        type: "object",
        properties: {
          customerName: { type: "string" },
          customerPhone: { type: "string", description: "Teléfono de contacto" },
          serviceId: { type: "string" },
          addonIds: { type: "array", items: { type: "string" } },
          startAt: { type: "string", description: "ISO 8601 con offset, p. ej. 2026-12-15T10:00:00+01:00" },
        },
        required: ["customerName", "customerPhone", "serviceId", "startAt"],
        additionalProperties: false,
      },
    },
  },
  {
    name: "update_reservation",
    description:
      "Modifica una cita existente. Requiere el teléfono con el que se reservó (identifica la reserva). Revalida la disponibilidad del nuevo horario. No permite cambios con menos de 12 horas de antelación: en ese caso responde que lo aprueba la dueña.",
    inputSchema: {
      json: {
        type: "object",
        properties: {
          appointmentId: { type: "string" },
          customerPhone: { type: "string" },
          serviceId: { type: "string" },
          addonIds: { type: "array", items: { type: "string" } },
          startAt: { type: "string" },
          customerName: { type: "string" },
        },
        required: ["appointmentId", "customerPhone"],
        additionalProperties: false,
      },
    },
  },
  {
    name: "cancel_reservation",
    description:
      "Cancela una cita existente y libera su horario. Requiere el teléfono con el que se reservó. No permite cancelar con menos de 12 horas de antelación: en ese caso responde que lo aprueba la dueña.",
    inputSchema: {
      json: {
        type: "object",
        properties: {
          appointmentId: { type: "string" },
          customerPhone: { type: "string" },
        },
        required: ["appointmentId", "customerPhone"],
        additionalProperties: false,
      },
    },
  },
];

export const TOOL_DEFINITIONS: Tool[] = TOOL_SPECS.map((spec) => ({ toolSpec: spec }));

function ok(payload: object): Record<string, unknown> {
  return { status: "ok", ...payload };
}

function confirmed(payload: object): Record<string, unknown> {
  // Solo se emite tras guardar correctamente en DynamoDB.
  return { status: "confirmed", ...payload };
}

function error(code: string, message: string): Record<string, unknown> {
  return { status: "error", code, message, confirmed: false };
}

/**
 * Ejecuta una herramienta pedida por el modelo. Siempre devuelve JSON;
 * nunca lanza (un fallo se comunica al modelo como resultado de herramienta
 * para que lo explique al cliente sin confirmar nada).
 */
export async function executeTool(
  name: string,
  input: unknown,
  ctx: ToolContext,
): Promise<Record<string, unknown>> {
  try {
    switch (name) {
      case "list_services": {
        const now = new Date();
        const today = localDateKey(now, SALON_TIMEZONE);
        metric("ToolExecutions", 1, { tool: name, result: "ok" });
        logInfo("tool_ejecutada", { tool: name, conversationId: ctx.conversationId });
        return ok({
          salon: {
            name: SALON_NAME,
            address: SALON_ADDRESS,
            phone: SALON_PHONE,
            timezone: SALON_TIMEZONE,
            cancelLeadHours: CANCEL_MIN_LEAD_HOURS,
            fictitiousConfig: true,
          },
          // Fecha y hora actuales en la zona del salón: fuente de verdad para
          // "hoy", "mañana" y cualquier día concreto que mencione el cliente.
          today,
          now: now.toISOString(),
          nextDays: nextDaysInfo(today, 7),
          // Catálogo en texto plano: la IA lo copia tal cual (regla 7).
          catalogText: serviceCatalogText(),
          services: SERVICES,
        });
      }

      case "find_appointments": {
        const params = findToolSchema.parse(input);
        const result = await findUpcomingByPhoneCore({
          customerPhone: params.customerPhone,
        });
        if (!result.ok) {
          metric("ToolExecutions", 1, { tool: name, result: "error" });
          return error(result.failure.code, result.failure.message);
        }
        metric("ToolExecutions", 1, { tool: name, result: "ok" });
        // Sin datos personales en logs: solo el número de citas halladas.
        logInfo("tool_ejecutada", {
          tool: name,
          conversationId: ctx.conversationId,
          citas: result.value.appointments.length,
        });
        return ok({
          count: result.value.appointments.length,
          appointments: result.value.appointments,
        });
      }

      case "search_availability": {
        const params = availabilityQuerySchema.parse(input);
        const result = await getAvailabilityCore(params);
        if (!result.ok) {
          metric("ToolExecutions", 1, { tool: name, result: "error" });
          return error(result.failure.code, result.failure.message);
        }
        metric("ToolExecutions", 1, { tool: name, result: "ok" });
        logInfo("tool_ejecutada", {
          tool: name,
          conversationId: ctx.conversationId,
          date: result.value.date,
          serviceId: result.value.serviceId,
          slots: result.value.slots.length,
        });
        return ok(result.value);
      }

      case "create_reservation": {
        const params = createToolSchema.parse(input);
        // Idempotencia por llamada a herramienta: un reintento tras timeout
        // devuelve la misma cita y nunca crea duplicados.
        const idempotencyKey = `${ctx.conversationId}:${ctx.toolUseId}`;
        const result = await createReservationCore({
          ...params,
          source: "chat",
          idempotencyKey,
        });
        if (!result.ok) {
          metric("ToolExecutions", 1, { tool: name, result: result.failure.code });
          return error(result.failure.code, result.failure.message);
        }
        metric("ToolExecutions", 1, {
          tool: name,
          result: result.value.replay ? "replay" : "confirmed",
        });
        logInfo("tool_ejecutada", {
          tool: name,
          conversationId: ctx.conversationId,
          appointmentId: result.value.appointment.id,
          serviceId: result.value.appointment.serviceId,
        });
        return confirmed({
          appointmentId: result.value.appointment.id,
          startAt: result.value.appointment.startAt,
          durationMinutes: result.value.appointment.durationMinutes,
          serviceId: result.value.appointment.serviceId,
        });
      }

      case "update_reservation": {
        const params = updateToolSchema.parse(input);
        const result = await updateReservationCore({
          appointmentId: params.appointmentId,
          actor: "chat",
          customerPhone: params.customerPhone,
          patch: {
            serviceId: params.serviceId,
            addonIds: params.addonIds,
            startAt: params.startAt,
            customerName: params.customerName,
          },
        });
        if (!result.ok) {
          metric("ToolExecutions", 1, { tool: name, result: result.failure.code });
          return error(result.failure.code, result.failure.message);
        }
        metric("ToolExecutions", 1, { tool: name, result: "ok" });
        logInfo("tool_ejecutada", {
          tool: name,
          conversationId: ctx.conversationId,
          appointmentId: params.appointmentId,
        });
        return ok({
          appointmentId: params.appointmentId,
          startAt: result.value.appointment.startAt,
          serviceId: result.value.appointment.serviceId,
          status: result.value.appointment.status,
        });
      }

      case "cancel_reservation": {
        const params = cancelToolSchema.parse(input);
        const result = await cancelReservationCore({
          appointmentId: params.appointmentId,
          actor: "chat",
          customerPhone: params.customerPhone,
        });
        if (!result.ok) {
          metric("ToolExecutions", 1, { tool: name, result: result.failure.code });
          return error(result.failure.code, result.failure.message);
        }
        metric("ToolExecutions", 1, { tool: name, result: "ok" });
        logInfo("tool_ejecutada", {
          tool: name,
          conversationId: ctx.conversationId,
          appointmentId: params.appointmentId,
        });
        return ok({ appointmentId: params.appointmentId, status: "cancelled" });
      }

      default:
        return error("unknown_tool", `Herramienta desconocida: ${name}`);
    }
  } catch (err) {
    if (err instanceof z.ZodError) {
      metric("ToolExecutions", 1, { tool: name, result: "validation_error" });
      return error(
        "validation_error",
        err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
      );
    }
    metric("ToolExecutions", 1, { tool: name, result: "internal_error" });
    logInfo("tool_error_interno", {
      tool: name,
      errorName: (err as { name?: string })?.name ?? "unknown",
    });
    return error("internal_error", "No se pudo completar la operación.");
  }
}
