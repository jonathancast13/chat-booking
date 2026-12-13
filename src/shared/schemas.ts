import { z } from "zod";

/**
 * Esquemas de validación (Zod) de las operaciones de backend.
 * Son la frontera de confianza: todo dato que entra a la API —desde el chat
 * o desde el panel— se valida aquí antes de tocar la agenda.
 */

/**
 * Teléfono: se admite formato humano (espacios, puntos, guiones) con opcional
 * "+"; la normalización a E.164 se hace en el backend antes de guardar.
 */
export const phoneSchema = z
  .string()
  .min(7, "Teléfono demasiado corto")
  .max(20, "Teléfono demasiado largo")
  .regex(/^\+?[0-9\s.-]+$/, "Teléfono no válido (solo dígitos, espacios, puntos o guiones)");

export const customerNameSchema = z
  .string()
  .trim()
  .min(2, "Indica tu nombre")
  .max(80, "Nombre demasiado largo");

/** Clave de idempotencia: hace reintentos seguros tras un timeout. */
export const idempotencyKeySchema = z.string().min(16).max(64);

/** Fecha local del salón en formato YYYY-MM-DD. */
export const localDateSchema = z.iso.date();

/** Inicio en ISO 8601 con offset (p. ej. 2026-12-15T10:00:00+01:00). */
export const isoDateTimeSchema = z.iso.datetime({ offset: true });

export const serviceIdSchema = z.string().min(1).max(64);

/** Crear cita (usado por el chat y por el panel manual de la dueña). */
export const createAppointmentSchema = z.object({
  customerName: customerNameSchema,
  customerPhone: phoneSchema,
  serviceId: serviceIdSchema,
  addonIds: z.array(serviceIdSchema).max(3).default([]),
  startAt: isoDateTimeSchema,
  /** Origen de la cita: el chatbot o la dueña manualmente. */
  source: z.enum(["chat", "manual"]).default("manual"),
  idempotencyKey: idempotencyKeySchema,
});
export type CreateAppointmentInput = z.infer<typeof createAppointmentSchema>;

/** Modificar cita (revalida disponibilidad antes de guardar). */
export const updateAppointmentSchema = z.object({
  appointmentId: z.string().min(1).max(64),
  serviceId: serviceIdSchema.optional(),
  addonIds: z.array(serviceIdSchema).max(3).optional(),
  startAt: isoDateTimeSchema.optional(),
  customerName: customerNameSchema.optional(),
  customerPhone: phoneSchema.optional(),
  idempotencyKey: idempotencyKeySchema,
});
export type UpdateAppointmentInput = z.infer<typeof updateAppointmentSchema>;

/** Registrar asistencia de una cita pasada. */
export const attendanceSchema = z.object({
  appointmentId: z.string().min(1).max(64),
  attendance: z.enum(["attended", "no_show", "pending"]),
});
export type AttendanceInput = z.infer<typeof attendanceSchema>;

/** Consulta de disponibilidad. */
export const availabilityQuerySchema = z.object({
  date: localDateSchema,
  serviceId: serviceIdSchema,
  addonIds: z.array(serviceIdSchema).max(3).default([]),
});
export type AvailabilityQuery = z.infer<typeof availabilityQuerySchema>;

/**
 * Petición de chat. El historial de la conversación vive en el SERVIDOR
 * (ítem CHAT#<conversationId> con TTL): el navegador solo envía el mensaje
 * nuevo, no la conversación completa.
 */
export const chatRequestSchema = z.object({
  conversationId: z.string().min(8).max(64),
  message: z.string().min(1, "El mensaje no puede estar vacío").max(4000),
});
export type ChatRequest = z.infer<typeof chatRequestSchema>;

/** Mensaje almacenado en el historial del servidor (máx. 30 por conversación). */
export const chatMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().max(4000),
});
