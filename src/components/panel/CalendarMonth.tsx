"use client";

import { ArrowLeft, ArrowRight } from "@/components/icons";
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
      className="agenda-card mt-4 p-4 sm:p-5"
    >
      <header className="mb-3 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onChangeMonth(shiftMonth(month, -1))}
          aria-label="Mes anterior"
          className="flex min-h-[44px] min-w-[44px] touch-manipulation items-center justify-center rounded-md text-muted transition-colors hover:bg-secondary hover:text-ink"
        >
          <ArrowLeft size={18} />
        </button>

        <h2 className="font-display text-2xl text-ink">{monthTitle(month)}</h2>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToday}
            className="min-h-[44px] touch-manipulation rounded-full border border-border px-4 text-xs text-ink transition-colors hover:border-gold hover:bg-secondary"
          >
            Hoy
          </button>
          <button
            type="button"
            onClick={() => onChangeMonth(shiftMonth(month, 1))}
            aria-label="Mes siguiente"
            className="flex min-h-[44px] min-w-[44px] touch-manipulation items-center justify-center rounded-md text-muted transition-colors hover:bg-secondary hover:text-ink"
          >
            <ArrowRight size={18} />
          </button>
        </div>
      </header>

      <div
        aria-hidden="true"
        className="grid grid-cols-7 gap-1 text-center font-mono text-[0.65rem] tracking-wide text-muted uppercase"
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
              className={`relative flex min-h-[52px] touch-manipulation flex-col items-center justify-center gap-0.5 rounded-md border transition-colors ${
                selected
                  ? "border-ink bg-ink text-on-dark"
                  : day.isToday
                    ? "border-gold text-ink hover:bg-secondary"
                    : day.inMonth
                      ? "border-transparent text-ink hover:bg-secondary"
                      : "border-transparent text-ink/30 hover:bg-secondary"
              }`}
            >
              <span className="font-mono text-sm tabular-nums">
                {day.dayOfMonth}
              </span>

              {day.count > 0 && (
                <span
                  className={`flex items-center gap-1 font-mono text-[0.6rem] tabular-nums ${
                    selected ? "text-on-dark/80" : "text-gold-dark"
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
                    selected ? "bg-gold" : "bg-amber-500"
                  }`}
                />
              )}
            </button>
          );
        })}
      </div>

      <p className="mt-3 font-mono text-[0.65rem] tracking-wide text-muted">
        <span aria-hidden="true" className="text-gold-dark">
          ●
        </span>{" "}
        citas confirmadas ·{" "}
        <span aria-hidden="true" className="text-amber-600">
          ●
        </span>{" "}
        asistencia pendiente
      </p>
    </section>
  );
}
