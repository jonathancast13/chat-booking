"use client";

import {
  dayLabel,
  monthTitle,
  shiftMonth,
  WEEKDAY_SHORT,
  WEEK_ORDER,
  type MonthDay,
} from "./calendar";

/**
 * Calendario mensual del panel: 6 semanas fijas (lunes primero), navegación
 * de mes y selección de día. Las citas canceladas no se muestran; la celda
 * conserva su espacio porque la rejilla es fija.
 */

interface Props {
  /** Mes visible en formato "YYYY-MM". */
  month: string;
  /** 42 celdas de `monthGrid()`. */
  days: MonthDay[];
  /** Día seleccionado (YYYY-MM-DD), no tiene por qué ser del mes visible. */
  selectedDate: string;
  onSelectDate: (date: string) => void;
  onChangeMonth: (month: string) => void;
  onToday: () => void;
}

function countLabel(count: number): string {
  return count === 1 ? "1 cita" : `${count} citas`;
}

export function CalendarMonth({
  month,
  days,
  selectedDate,
  onSelectDate,
  onChangeMonth,
  onToday,
}: Props) {
  return (
    <section
      aria-label="Calendario de citas"
      className="rounded-2xl border border-gold/25 bg-ink-raise p-3 sm:p-4"
    >
      <header className="mb-3 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onChangeMonth(shiftMonth(month, -1))}
          aria-label="Mes anterior"
          className="flex min-h-[40px] min-w-[40px] touch-manipulation items-center justify-center rounded-xl text-paper/70 transition-colors hover:bg-white/10 hover:text-paper"
        >
          ←
        </button>

        <h2 className="font-display text-xl text-paper sm:text-2xl">
          {monthTitle(month)}
        </h2>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToday}
            className="min-h-[40px] touch-manipulation rounded-full border border-gold/40 px-3 text-xs text-paper/80 transition-colors hover:border-gold hover:text-paper"
          >
            Hoy
          </button>
          <button
            type="button"
            onClick={() => onChangeMonth(shiftMonth(month, 1))}
            aria-label="Mes siguiente"
            className="flex min-h-[40px] min-w-[40px] touch-manipulation items-center justify-center rounded-xl text-paper/70 transition-colors hover:bg-white/10 hover:text-paper"
          >
            →
          </button>
        </div>
      </header>

      <div
        aria-hidden="true"
        className="grid grid-cols-7 gap-1 text-center font-mono text-[0.6rem] tracking-wide text-paper/40 uppercase"
      >
        {WEEK_ORDER.map((day) => (
          <span key={day}>{WEEKDAY_SHORT[day]}</span>
        ))}
      </div>

      <div className="mt-1.5 grid grid-cols-7 gap-1">
        {days.map((day) => {
          const selected = day.date === selectedDate;
          const description = [
            dayLabel(day.date),
            day.count > 0 ? countLabel(day.count) : "sin citas",
            day.pendingAttendance > 0 ? "asistencia pendiente" : null,
          ]
            .filter(Boolean)
            .join(", ");

          return (
            <button
              key={day.date}
              type="button"
              onClick={() => onSelectDate(day.date)}
              aria-pressed={selected}
              aria-label={description}
              className={`relative flex min-h-[52px] touch-manipulation flex-col items-center justify-center gap-0.5 rounded-xl border transition-colors ${
                selected
                  ? "border-gold bg-gold text-ink"
                  : day.isToday
                    ? "border-gold/60 text-paper hover:bg-white/5"
                    : day.inMonth
                      ? "border-transparent text-paper/80 hover:bg-white/5"
                      : "border-transparent text-paper/25 hover:bg-white/5"
              }`}
            >
              <span className="font-mono text-sm tabular-nums">
                {day.dayOfMonth}
              </span>

              {day.count > 0 && (
                <span
                  className={`flex items-center gap-1 font-mono text-[0.6rem] tabular-nums ${
                    selected ? "text-ink/80" : "text-gold"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="h-1 w-1 rounded-full bg-current opacity-80"
                  />
                  {day.count}
                </span>
              )}

              {day.pendingAttendance > 0 && (
                <span
                  aria-hidden="true"
                  className={`absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full ${
                    selected ? "bg-ink" : "bg-amber-400"
                  }`}
                />
              )}
            </button>
          );
        })}
      </div>

      <p className="mt-3 font-mono text-[0.6rem] tracking-wide text-paper/40">
        <span aria-hidden="true" className="text-gold">
          ●
        </span>{" "}
        citas confirmadas ·{" "}
        <span aria-hidden="true" className="text-amber-400">
          ●
        </span>{" "}
        asistencia pendiente
      </p>
    </section>
  );
}
