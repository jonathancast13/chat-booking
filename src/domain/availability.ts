import { occupancySlotKeys, SALON_SCHEDULE, type ScheduleConfig } from "./schedule";

/**
 * Filtra los inicios candidatos eliminando los que chocan con slots ya
 * reclamados (reservas existentes) de ese día local.
 *
 * @param claimedTimes horas "HH:MM" ya reclamadas para la fecha del candidato
 */
export function filterFreeStarts(
  candidates: string[],
  durationMinutes: number,
  claimedTimes: ReadonlySet<string>,
  cfg: ScheduleConfig = SALON_SCHEDULE,
): string[] {
  return candidates.filter((start) => {
    const keys = occupancySlotKeys(start, durationMinutes, cfg);
    // La ocupación nunca cruza la medianoche (el cierre más tardío es 19:00
    // y la cita más larga dura 150 min), así que basta comprobar la hora.
    return keys.every((key) => {
      const time = key.split("#")[2];
      return !claimedTimes.has(time);
    });
  });
}
