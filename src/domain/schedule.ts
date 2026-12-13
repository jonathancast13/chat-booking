import {
  APPOINTMENT_MARGIN_MINUTES,
  OPENING_HOURS,
  SALON_TIMEZONE,
  SCHEDULE_GRID_MINUTES,
  type OpeningHours,
  type Weekday,
} from "@/shared/config/salon";
import {
  isoWithOffset,
  localDateKey,
  minutesOfDay,
  secondsOfDay,
  weekdayOf,
  weekdayOfLocalDate,
  zonedToUtc,
} from "./timezone";

/**
 * Motor de agenda (puro, sin dependencias de AWS).
 *
 * Reglas:
 * - Los inicios válidos caen en la rejilla de SCHEDULE_GRID_MINUTES (10 min).
 * - La cita (servicio + addons) debe terminar antes del cierre.
 * - Cada cita ocupa [inicio, inicio + duración + margen) redondeado hacia
 *   arriba a la rejilla: esos son los "slots" que se reclaman de forma
 *   atómica para impedir reservas duplicadas/solapadas.
 */

export interface ScheduleConfig {
  timezone: string;
  openingHours: Record<Weekday, OpeningHours | null>;
  marginMinutes: number;
  gridMinutes: number;
}

/** Configuración por defecto del salón (ficticia, ver shared/config/salon.ts). */
export const SALON_SCHEDULE: ScheduleConfig = {
  timezone: SALON_TIMEZONE,
  openingHours: OPENING_HOURS,
  marginMinutes: APPOINTMENT_MARGIN_MINUTES,
  gridMinutes: SCHEDULE_GRID_MINUTES,
};

export type InvalidStartReason =
  | "invalid_time"
  | "grid_misaligned"
  | "closed"
  | "outside_opening_hours"
  | "in_the_past";

export type StartValidation =
  | { valid: true }
  | { valid: false; reason: InvalidStartReason };

function parseHhmm(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

/** Minutos que ocupa la cita en la rejilla (duración + margen, redondeado hacia arriba). */
export function occupancyMinutes(durationMinutes: number, cfg: ScheduleConfig): number {
  return Math.ceil((durationMinutes + cfg.marginMinutes) / cfg.gridMinutes) * cfg.gridMinutes;
}

/** Comprueba que un inicio sea válido para la duración dada. */
export function validateStart(
  startAtIso: string,
  durationMinutes: number,
  cfg: ScheduleConfig = SALON_SCHEDULE,
  now: Date = new Date(),
): StartValidation {
  const ms = Date.parse(startAtIso);
  if (Number.isNaN(ms)) return { valid: false, reason: "invalid_time" };

  const start = new Date(ms);
  const seconds = secondsOfDay(start, cfg.timezone);
  if (seconds % (cfg.gridMinutes * 60) !== 0) {
    return { valid: false, reason: "grid_misaligned" };
  }

  const weekday = weekdayOf(start, cfg.timezone);
  const opening = cfg.openingHours[weekday];
  if (!opening) return { valid: false, reason: "closed" };

  const startMin = minutesOfDay(start, cfg.timezone);
  const openMin = parseHhmm(opening.open);
  const closeMin = parseHhmm(opening.close);
  if (startMin < openMin || startMin + durationMinutes > closeMin) {
    return { valid: false, reason: "outside_opening_hours" };
  }

  if (ms < now.getTime()) return { valid: false, reason: "in_the_past" };

  return { valid: true };
}

/**
 * Todos los inicios válidos (rejilla) de una fecha local para una duración.
 * La fecha debe estar en el pasado: se generan propuestas candidatas.
 */
export function generateStartCandidates(
  dateKey: string,
  durationMinutes: number,
  cfg: ScheduleConfig = SALON_SCHEDULE,
): string[] {
  const weekday = weekdayOfLocalDate(dateKey, cfg.timezone);
  const opening = cfg.openingHours[weekday];
  if (!opening) return [];

  const openMin = parseHhmm(opening.open);
  const closeMin = parseHhmm(opening.close);
  const starts: string[] = [];

  for (let m = openMin; m + durationMinutes <= closeMin; m += cfg.gridMinutes) {
    const hh = String(Math.floor(m / 60)).padStart(2, "0");
    const mm = String(m % 60).padStart(2, "0");
    const instant = zonedToUtc(dateKey, `${hh}:${mm}`, cfg.timezone);
    starts.push(isoWithOffset(instant, cfg.timezone));
  }
  return starts;
}

/** Intervalo de ocupación real [inicio, fin) en ms, redondeado a la rejilla. */
export function occupancyInterval(
  startAtIso: string,
  durationMinutes: number,
  cfg: ScheduleConfig = SALON_SCHEDULE,
): { startMs: number; endMs: number } {
  const startMs = Date.parse(startAtIso);
  if (Number.isNaN(startMs)) throw new Error(`Inicio inválido: ${startAtIso}`);
  const endMs = startMs + occupancyMinutes(durationMinutes, cfg) * 60000;
  return { startMs, endMs };
}

/**
 * Claves de los slots que debe reclamar una cita para bloquear su intervalo.
 * Formato legible sin datos personales: SLOT#YYYY-MM-DD#HH:MM
 */
export function occupancySlotKeys(
  startAtIso: string,
  durationMinutes: number,
  cfg: ScheduleConfig = SALON_SCHEDULE,
): string[] {
  const { startMs } = occupancyInterval(startAtIso, durationMinutes, cfg);
  const count = occupancyMinutes(durationMinutes, cfg) / cfg.gridMinutes;
  const keys: string[] = [];
  for (let i = 0; i < count; i++) {
    const bucket = new Date(startMs + i * cfg.gridMinutes * 60000);
    const dateKey = localDateKey(bucket, cfg.timezone);
    const totalMin = minutesOfDay(bucket, cfg.timezone);
    const hh = String(Math.floor(totalMin / 60)).padStart(2, "0");
    const mm = String(totalMin % 60).padStart(2, "0");
    keys.push(`SLOT#${dateKey}#${hh}:${mm}`);
  }
  return keys;
}

/** ¿Se solapan dos intervalos [a,b) y [c,d)? Contiguos NO solapan. */
export function rangesOverlap(
  a: { startMs: number; endMs: number },
  b: { startMs: number; endMs: number },
): boolean {
  return a.startMs < b.endMs && b.startMs < a.endMs;
}

/** Fecha local (YYYY-MM-DD) de un instante. */
export function localDateOf(instant: Date, cfg: ScheduleConfig = SALON_SCHEDULE): string {
  return localDateKey(instant, cfg.timezone);
}

/** Suma días a una fecha local YYYY-MM-DD (aritmética en UTC, sin efectos DST). */
export function addDaysToDateKey(dateKey: string, days: number): string {
  const base = Date.parse(`${dateKey}T00:00:00Z`);
  if (Number.isNaN(base)) throw new Error(`Fecha inválida: ${dateKey}`);
  return new Date(base + days * 24 * 3600 * 1000).toISOString().slice(0, 10);
}
