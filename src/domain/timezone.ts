/**
 * Utilidades puras de zona horaria (sin dependencias externas).
 * Toda la agenda se interpreta en la zona horaria del salón (Europe/Madrid).
 */

const WEEKDAY_TO_KEY: Record<string, WeekdayKey> = {
  Mon: "mon",
  Tue: "tue",
  Wed: "wed",
  Thu: "thu",
  Fri: "fri",
  Sat: "sat",
  Sun: "sun",
};

export type WeekdayKey = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

function partsFormatter(timeZone: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
}

function wallParts(instant: Date, timeZone: string) {
  const parts = partsFormatter(timeZone).formatToParts(instant);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value ?? "0");
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
    second: get("second"),
  };
}

/** Fecha local (YYYY-MM-DD) de un instante en la zona horaria dada. */
export function localDateKey(instant: Date, timeZone: string): string {
  const p = wallParts(instant, timeZone);
  const mm = String(p.month).padStart(2, "0");
  const dd = String(p.day).padStart(2, "0");
  return `${p.year}-${mm}-${dd}`;
}

/** Minuto local desde medianoche (0–1439) de un instante. */
export function minutesOfDay(instant: Date, timeZone: string): number {
  const p = wallParts(instant, timeZone);
  return p.hour * 60 + p.minute;
}

/** Segundo local desde medianoche (para comprobar alineación a la rejilla). */
export function secondsOfDay(instant: Date, timeZone: string): number {
  const p = wallParts(instant, timeZone);
  return p.hour * 3600 + p.minute * 60 + p.second;
}

/** Día de la semana (mon..sun) de un instante en la zona horaria dada. */
export function weekdayOf(instant: Date, timeZone: string): WeekdayKey {
  const short = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
  }).format(instant);
  const key = WEEKDAY_TO_KEY[short];
  if (!key) throw new Error(`Día de la semana no reconocido: ${short}`);
  return key;
}

/** Día de la semana de una fecha local YYYY-MM-DD. */
export function weekdayOfLocalDate(dateKey: string, timeZone: string): WeekdayKey {
  // Mediodía UTC cae dentro del mismo día local en cualquier zona razonable.
  return weekdayOf(new Date(`${dateKey}T12:00:00Z`), timeZone);
}

/** Desplazamiento UTC de un instante en minutos (p. ej. 60 para CET). */
function tzOffsetMinutes(instantMs: number, timeZone: string): number {
  const p = wallParts(new Date(instantMs), timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - instantMs) / 60000);
}

/**
 * Convierte una hora de pared local (YYYY-MM-DD + HH:mm) a un instante UTC.
 * Dos pasadas para manejar cambios de hora (DST) de forma robusta.
 */
export function zonedToUtc(dateKey: string, hhmm: string, timeZone: string): Date {
  const desiredWallMs = Date.parse(`${dateKey}T${hhmm}:00Z`);
  if (Number.isNaN(desiredWallMs)) {
    throw new Error(`Fecha u hora inválida: ${dateKey} ${hhmm}`);
  }
  let utcMs = desiredWallMs - tzOffsetMinutes(desiredWallMs, timeZone) * 60000;
  utcMs = desiredWallMs - tzOffsetMinutes(utcMs, timeZone) * 60000;
  return new Date(utcMs);
}

function formatOffset(offsetMinutes: number): string {
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMinutes);
  const hh = String(Math.floor(abs / 60)).padStart(2, "0");
  const mm = String(abs % 60).padStart(2, "0");
  return `${sign}${hh}:${mm}`;
}

/**
 * ISO 8601 con offset local, p. ej. 2026-12-14T10:00:00+01:00.
 * Es el formato en que se guarda `startAt` en la agenda.
 */
export function isoWithOffset(instant: Date, timeZone: string): string {
  const p = wallParts(instant, timeZone);
  const mm = String(p.month).padStart(2, "0");
  const dd = String(p.day).padStart(2, "0");
  const hh = String(p.hour).padStart(2, "0");
  const mi = String(p.minute).padStart(2, "0");
  const ss = String(p.second).padStart(2, "0");
  const offset = formatOffset(tzOffsetMinutes(instant.getTime(), timeZone));
  return `${p.year}-${mm}-${dd}T${hh}:${mi}:${ss}${offset}`;
}
