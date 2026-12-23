/**
 * Tipos de dominio compartidos entre frontend, chat y panel.
 * Son el contrato único del MVP: el chat y el panel usan la misma agenda.
 */

/** Estado administrativo de una cita (la asistencia se gestiona aparte). */
export type AppointmentStatus = "confirmed" | "cancelled";

/** Asistencia de citas pasadas. "pending" = pendiente de marcar. */
export type AttendanceStatus = "pending" | "attended" | "no_show";

/** Quién creó la cita: el chatbot o la dueña manualmente. */
export type AppointmentSource = "chat" | "manual";

export interface Appointment {
  id: string;
  /** Inicio en ISO 8601 con offset, interpretado en Europe/Madrid. */
  startAt: string;
  /** Duración total en minutos (servicio base + addons). */
  durationMinutes: number;
  serviceId: string;
  addonIds: string[];
  /** Datos personales mínimos para reservar: nombre y teléfono. */
  customerName: string;
  customerPhone: string;
  status: AppointmentStatus;
  attendance: AttendanceStatus;
  source: AppointmentSource;
  createdAt: string;
  updatedAt: string;
}

/** Un hueco candidato de inicio ofrecido al cliente. */
export interface AvailabilitySlot {
  startAt: string;
  durationMinutes: number;
}

/** Resumen sin datos personales, para listados y métricas. */
export interface AppointmentSummary {
  id: string;
  startAt: string;
  durationMinutes: number;
  serviceId: string;
  status: AppointmentStatus;
  attendance: AttendanceStatus;
  source: AppointmentSource;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

/** Opción rápida (botón) que el asistente ofrece en la interfaz del chat. */
export interface ChatQuickReply {
  /** Texto visible en el botón y en la burbuja del usuario. */
  label: string;
  /** Mensaje que se envía al asistente al pulsar el botón. */
  message: string;
}

/** Resultado de una operación de reserva del backend (nunca lo decide el modelo). */
export type BookingResult =
  | { ok: true; appointment: Appointment }
  | { ok: false; code: BookingErrorCode; message: string };

export type BookingErrorCode =
  | "slot_unavailable" // el intervalo ya está ocupado o no es un inicio válido
  | "outside_opening_hours" // fuera de horario o cerrado
  | "invalid_service" // servicio/addon inexistente
  | "not_found" // cita inexistente
  | "conflict" // revalidación falló al modificar
  | "storage_error" // no se pudo comprobar ni guardar: NO confirmado
  | "validation_error";
