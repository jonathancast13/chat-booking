import { localDateKey } from "@/domain/timezone";
import { SALON_TIMEZONE, type Weekday } from "@/shared/config/salon";
import type { Appointment } from "@/shared/types";

/**
 * Lógica pura del calendario del panel (sin React ni DOM): rejilla del mes,
 * agrupación de citas por día y helpers de fecha. Se testea en node.
 * Las citas canceladas se excluyen del calendario (el hueco de la celda se
 * mantiene porque la rejilla es fija).
 */

export const WEEKDAY_LABELS: Record<Weekday, string> = {
  mon: "lunes",
  tue: "martes",
  wed: "miércoles",
  thu: "jueves",
  fri: "viernes",
  sat: "sábado",
  sun: "domingo",
};

/** Cabecera corta de la rejilla (lunes primero). */
export const WEEKDAY_SHORT: Record<Weekday, string> = {
  mon: "Lun",
  tue: "Mar",
  wed: "Mié",
  thu: "Jue",
  fri: "Vie",
  sat: "Sáb",
  sun: "Dom",
};

export const WEEK_ORDER: Weekday[] = [
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun",
];

/** Suma días a una fecha local YYYY-MM-DD (aritmética en UTC, sin DST). */
export function addDays(dateKey: string, days: number): string {
  const base = Date.parse(`${dateKey}T00:00:00Z`);
  return new Date(base + days * 24 * 3600 * 1000).toISOString().slice(0, 10);
}

/** Fecha de hoy en la zona del salón (Europe/Madrid), YYYY-MM-DD. */
export function todayKey(): string {
  return localDateKey(new Date(), SALON_TIMEZONE);
}

/** "YYYY-MM" del mes al que pertenece una fecha. */
export function monthKeyOf(dateKey: string): string {
  return dateKey.slice(0, 7);
}

/** Desplaza un mes "YYYY-MM" n meses (n puede ser negativo). */
export function shiftMonth(monthKey: string, months: number): string {
  const [year, month] = monthKey.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1 + months, 1));
  return date.toISOString().slice(0, 7);
}

/** Primer y último día del mes (para el rango `from`/`to` de la API). */
export function monthBounds(monthKey: string): { from: string; to: string } {
  const [year, month] = monthKey.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    from: `${monthKey}-01`,
    to: `${monthKey}-${String(lastDay).padStart(2, "0")}`,
  };
}

/** "diciembre de 2026" (primera letra en mayúscula). */
export function monthTitle(monthKey: string): string {
  const [year, month] = monthKey.split("-").map(Number);
  const text = new Intl.DateTimeFormat("es-ES", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, 15)));
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

/** Día de la semana de una fecha YYYY-MM-DD. */
export function weekdayKey(dateKey: string): Weekday {
  const keys: Weekday[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
  const index = new Date(`${dateKey}T12:00:00Z`).getUTCDay();
  return keys[index];
}

/** "Lunes 14 de diciembre de 2026". */
export function dayLabel(dateKey: string): string {
  const weekday = WEEKDAY_LABELS[weekdayKey(dateKey)];
  const formatted = new Intl.DateTimeFormat("es-ES", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(`${dateKey}T12:00:00Z`));
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} ${formatted}`;
}

/** Hora "HH:mm" de un ISO en la zona del salón. */
export function formatTime(iso: string): string {
  return new Intl.DateTimeFormat("es-ES", {
    timeZone: SALON_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

/** Fecha local (Europe/Madrid) de una cita a partir de su ISO. */
export function appointmentDateKey(startAt: string): string {
  return localDateKey(new Date(startAt), SALON_TIMEZONE);
}

/** Citas de un día concreto (incluye canceladas; el consumidor decide). */
export function appointmentsOnDate(
  appointments: Appointment[],
  dateKey: string,
): Appointment[] {
  return appointments.filter((a) => appointmentDateKey(a.startAt) === dateKey);
}

export interface MonthDay {
  /** Fecha YYYY-MM-DD. */
  date: string;
  dayOfMonth: number;
  /** ¿Pertenece al mes visible? (las celdas vecinas se atenúan). */
  inMonth: boolean;
  isToday: boolean;
  /** Citas confirmadas (las canceladas no cuentan). */
  count: number;
  /** Citas terminadas con asistencia sin marcar. */
  pendingAttendance: number;
}

/**
 * Rejilla de 6 semanas (42 celdas, lunes primero) del mes indicado.
 * Las citas canceladas no se cuentan; la celda conserva su espacio porque la
 * rejilla es fija.
 */
export function monthGrid(
  monthKey: string,
  appointments: Appointment[] = [],
  today: string = todayKey(),
  now: number = Date.now(),
): MonthDay[] {
  const [year, month] = monthKey.split("-").map(Number);
  const first = new Date(Date.UTC(year, month - 1, 1));
  // Lunes = 0 … domingo = 6.
  const offset = (first.getUTCDay() + 6) % 7;
  const start = new Date(first.getTime() - offset * 24 * 3600 * 1000);

  const byDay = new Map<string, Appointment[]>();
  for (const appointment of appointments) {
    const key = appointmentDateKey(appointment.startAt);
    const list = byDay.get(key);
    if (list) list.push(appointment);
    else byDay.set(key, [appointment]);
  }

  const days: MonthDay[] = [];
  for (let i = 0; i < 42; i += 1) {
    const cell = new Date(start.getTime() + i * 24 * 3600 * 1000);
    const date = cell.toISOString().slice(0, 10);
    const confirmed = (byDay.get(date) ?? []).filter(
      (a) => a.status === "confirmed",
    );
    const pendingAttendance = confirmed.filter(
      (a) =>
        Date.parse(a.startAt) + a.durationMinutes * 60000 < now &&
        a.attendance === "pending",
    ).length;
    days.push({
      date,
      dayOfMonth: cell.getUTCDate(),
      inMonth: cell.getUTCMonth() === month - 1,
      isToday: date === today,
      count: confirmed.length,
      pendingAttendance,
    });
  }
  return days;
}
