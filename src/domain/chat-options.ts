import type { ChatQuickReply } from "@/shared/types";
import {
  SALON_TIMEZONE,
  SERVICES,
  type SalonService,
} from "@/shared/config/salon";
import { addDaysToDateKey } from "./schedule";
import { localDateKey, weekdayOfLocalDate } from "./timezone";

/**
 * Constructores de opciones rápidas (botones) del asistente de reservas.
 *
 * Puros y compartidos por el modo IA (Lambda), el modo básico por reglas y el
 * chat demo: las mismas opciones en todos los modos. `label` es lo que ve el
 * usuario (y lo que se pinta en su burbuja); `message` es lo que se envía al
 * asistente al pulsar el botón.
 */

/** Accesos rápidos iniciales (antes del primer mensaje). */
export const STARTER_QUICK_REPLIES: ChatQuickReply[] = [
  { label: "Reservar", message: "Quiero reservar una cita" },
  { label: "Disponibilidad", message: "¿Qué huecos hay libres?" },
  { label: "Servicios", message: "¿Qué servicios tenéis?" },
  { label: "Horario", message: "¿Cuál es el horario?" },
];

/** Siguiente paso tras completar una operación (reserva, cambio o cancelación). */
export function followUpQuickReplies(): ChatQuickReply[] {
  return [{ label: "Reservar otra cita", message: "Quiero reservar otra cita" }];
}

/** Un botón por servicio base reservable. */
export function serviceQuickReplies(): ChatQuickReply[] {
  return SERVICES.filter((s) => s.kind === "base").map((s) => ({
    label: `${s.name} · ${s.durationMinutes} min`,
    message: s.name,
  }));
}

/** Etiqueta corta "mié 23" de una clave local YYYY-MM-DD. */
export function shortDayLabel(dateKey: string): string {
  const parts = new Intl.DateTimeFormat("es-ES", {
    weekday: "short",
    day: "numeric",
    timeZone: "UTC",
  }).formatToParts(new Date(`${dateKey}T12:00:00Z`));
  const weekday = (parts.find((p) => p.type === "weekday")?.value ?? "").replace(
    /\./g,
    "",
  );
  const day = parts.find((p) => p.type === "day")?.value ?? "";
  return `${weekday} ${day}`.trim();
}

/** Etiqueta "10:00" de un instante ISO en la zona del salón. */
export function shortTimeLabel(iso: string): string {
  return new Intl.DateTimeFormat("es-ES", {
    timeZone: SALON_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

/**
 * Próximos días abiertos (sin domingos) desde hoy: «Hoy · mié 23»,
 * «Mañana · jue 24», «vie 25»… El `message` es la clave local YYYY-MM-DD.
 */
export function dayQuickReplies(
  options: { now?: Date; limit?: number } = {},
): ChatQuickReply[] {
  const now = options.now ?? new Date();
  const limit = options.limit ?? 6;
  const today = localDateKey(now, SALON_TIMEZONE);
  const result: ChatQuickReply[] = [];
  for (let i = 0; i < 21 && result.length < limit; i++) {
    const dateKey = addDaysToDateKey(today, i);
    if (weekdayOfLocalDate(dateKey, SALON_TIMEZONE) === "sun") continue;
    const prefix = i === 0 ? "Hoy" : i === 1 ? "Mañana" : undefined;
    result.push({
      label: prefix ? `${prefix} · ${shortDayLabel(dateKey)}` : shortDayLabel(dateKey),
      message: dateKey,
    });
  }
  return result;
}

/**
 * Opciones de hora para un día.
 * - "time": dentro de un paso de hora del flujo (`message` = "10:00").
 * - "booking": al mostrar disponibilidad: el `message` arranca la reserva con
 *   el servicio y el día ya indicados.
 */
export function slotQuickReplies(
  slots: ReadonlyArray<{ startAt: string }>,
  context: "time" | "booking" = "time",
  booking: { service?: SalonService; dateKey?: string } = {},
  limit = 12,
): ChatQuickReply[] {
  return slots.slice(0, limit).map((slot) => {
    const time = shortTimeLabel(slot.startAt);
    return {
      label: time,
      message:
        context === "booking" && booking.service && booking.dateKey
          ? `Quiero reservar ${booking.service.name} el ${booking.dateKey} a las ${time}`
          : time,
    };
  });
}

/** Datos mínimos de una cita para elegirla entre varias. */
export interface AppointmentChoice {
  id: string;
  startAt: string;
  serviceId: string;
}

/**
 * Opciones para elegir una cita entre varias (cancelar/cambiar).
 * - "numbered": el `message` es el número de opción (flujos por reglas).
 * - "byId": el `message` lleva el id de la cita (modo IA).
 */
export function pickQuickReplies(
  appointments: ReadonlyArray<AppointmentChoice>,
  mode: "numbered" | "byId" = "numbered",
): ChatQuickReply[] {
  return appointments.map((appointment, index) => {
    const label = `${shortDayLabel(localDateKey(new Date(appointment.startAt), SALON_TIMEZONE))} · ${shortTimeLabel(appointment.startAt)} · ${SERVICES.find((s) => s.id === appointment.serviceId)?.name ?? appointment.serviceId}`;
    return {
      label,
      message:
        mode === "numbered" ? String(index + 1) : `Sobre la cita ${appointment.id} (${label})`,
    };
  });
}
