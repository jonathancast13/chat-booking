"use client";

import { useEffect, useState } from "react";
import { SERVICES } from "@/shared/config/salon";
import type { Appointment } from "@/shared/types";
import {
  cancelAppointment,
  fetchServices,
  listAppointments,
  setAttendance,
  type ServicesResponse,
} from "@/lib/api";
import { AppointmentForm } from "./AppointmentForm";
import { CalendarMonth } from "./CalendarMonth";
import {
  addDays,
  appointmentsOnDate,
  dayLabel,
  formatTime,
  monthBounds,
  monthGrid,
  monthKeyOf,
  todayKey,
} from "./calendar";

/**
 * Agenda del panel: calendario mensual + listado del día seleccionado, con
 * creación/modificación/cancelación y registro de asistencia de citas
 * terminadas. La API se consulta por rango mensual (`from`/`to`).
 * Las citas canceladas se ocultan del calendario y del listado, dejando su
 * hueco reservado.
 */

function serviceLabel(id: string): string {
  return SERVICES.find((s) => s.id === id)?.name ?? id;
}

const STATUS_BADGES: Record<string, string> = {
  confirmed: "border border-emerald-400/30 bg-emerald-500/15 text-emerald-300",
  attended: "border border-sky-400/30 bg-sky-500/15 text-sky-300",
  no_show: "border border-red-400/30 bg-red-500/15 text-red-300",
  pending: "border border-amber-400/30 bg-amber-500/15 text-amber-300",
};

const SOURCE_LABELS: Record<string, string> = {
  chat: "Chat",
  manual: "Manual",
};

const ATTENDANCE_LABELS: Record<string, string> = {
  pending: "Pendiente",
  attended: "Asistió",
  no_show: "No asistió",
};

interface Props {
  idToken: string;
  onSignOut: () => void;
}

interface MonthData {
  month: string;
  appointments: Appointment[];
  /** Instante en que se cargó el mes: base para "cita terminada". */
  now: number;
}

export function Agenda({ idToken, onSignOut }: Props) {
  const [date, setDate] = useState(todayKey());
  const [month, setMonth] = useState(() => monthKeyOf(todayKey()));
  const [services, setServices] = useState<ServicesResponse | null>(null);
  const [monthData, setMonthData] = useState<MonthData | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [formMode, setFormMode] = useState<"closed" | "create" | "edit">("closed");
  const [editing, setEditing] = useState<Appointment | null>(null);

  useEffect(() => {
    let cancelled = false;
    const { from, to } = monthBounds(month);
    listAppointments(idToken, from, to)
      .then((response) => {
        if (!cancelled) {
          // `now` se captura aquí (callback), nunca durante el render.
          setMonthData({ month, appointments: response.appointments, now: Date.now() });
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "No se pudo leer la agenda. Inténtalo de nuevo.",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [idToken, month, reloadToken]);

  useEffect(() => {
    fetchServices()
      .then(setServices)
      .catch((err: unknown) => {
        setError(
          err instanceof Error
            ? err.message
            : "No se pudieron cargar los servicios. Inténtalo de nuevo.",
        );
      });
  }, []);

  async function runAction(action: () => Promise<unknown>, successMessage: string) {
    setError(null);
    setNotice(null);
    try {
      await action();
      setNotice(successMessage);
      setReloadToken((token) => token + 1);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "La operación no se completó. Inténtalo de nuevo.",
      );
    }
  }

  // Carga derivada: sin setState síncrono en efectos.
  const loaded = monthData?.month === month;
  const monthAppointments = loaded ? monthData.appointments : [];
  const now = loaded ? monthData.now : 0;
  const loading = !loaded;
  const appointments = appointmentsOnDate(monthAppointments, date);
  const confirmed = appointments.filter((a) => a.status === "confirmed");
  const days = monthGrid(month, monthAppointments, todayKey(), now);

  /** Solo se registra asistencia de citas terminadas (regla del piloto). */
  const pastAppointments = confirmed.filter(
    (a) => Date.parse(a.startAt) + a.durationMinutes * 60000 < now,
  );
  const pendingAttendance = pastAppointments.filter((a) => a.attendance === "pending");

  function selectDate(dateKey: string) {
    setDate(dateKey);
    const targetMonth = monthKeyOf(dateKey);
    if (targetMonth !== month) setMonth(targetMonth);
  }

  function goToToday() {
    const today = todayKey();
    setDate(today);
    setMonth(monthKeyOf(today));
  }

  return (
    <div className="space-y-4">
      {/* ---------------------------------------------------------- cabecera */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl text-paper">Agenda</h1>
        <div className="flex items-center gap-3 text-sm">
          <span
            translate="no"
            className="hidden font-serif text-sm italic text-gold-light sm:inline"
          >
            Destellos Nails
          </span>
          <button
            type="button"
            onClick={onSignOut}
            className="min-h-[40px] touch-manipulation rounded-full border border-gold/40 px-4 py-1.5 text-paper/80 transition-colors hover:border-gold hover:text-paper"
          >
            Cerrar sesión
          </button>
        </div>
      </header>

      {/* --------------------------------------------------------- calendario */}
      <CalendarMonth
        month={month}
        days={days}
        selectedDate={date}
        onSelectDate={selectDate}
        onChangeMonth={setMonth}
        onToday={goToToday}
      />

      {/* ------------------------------------------------------ navegación día */}
      <div className="rounded-2xl border border-gold/25 bg-ink-raise p-3">
        <p className="text-center font-serif text-lg text-paper">{dayLabel(date)}</p>
        <div className="mt-2 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => selectDate(addDays(date, -1))}
            className="flex min-h-[44px] touch-manipulation items-center gap-1.5 rounded-xl px-2.5 text-sm text-paper/70 transition-colors hover:bg-white/10 hover:text-paper"
            aria-label="Día anterior"
          >
            <span aria-hidden="true">←</span>
            <span className="hidden sm:inline">Anterior</span>
          </button>
          <input
            type="date"
            value={date}
            onChange={(event) => selectDate(event.target.value)}
            className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-gold/30 bg-ink px-2 text-center text-xs tabular-nums text-paper/80 sm:max-w-[11rem] sm:text-sm"
            aria-label="Elegir fecha"
          />
          <button
            type="button"
            onClick={() => selectDate(addDays(date, 1))}
            className="flex min-h-[44px] touch-manipulation items-center gap-1.5 rounded-xl px-2.5 text-sm text-paper/70 transition-colors hover:bg-white/10 hover:text-paper"
            aria-label="Día siguiente"
          >
            <span className="hidden sm:inline">Siguiente</span>
            <span aria-hidden="true">→</span>
          </button>
        </div>
      </div>

      {pendingAttendance.length > 0 && (
        <p
          role="status"
          className="rounded-xl border border-amber-400/40 bg-amber-500/10 px-3 py-2.5 text-sm text-amber-200"
        >
          {pendingAttendance.length} cita{pendingAttendance.length > 1 ? "s" : ""} de
          este día pasada{pendingAttendance.length > 1 ? "s" : ""} sin marcar
          asistencia.
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-red-400/40 bg-red-500/10 px-3 py-2.5 text-sm text-red-100"
        >
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="rounded-xl border border-emerald-400/40 bg-emerald-500/10 px-3 py-2.5 text-sm text-emerald-200"
        >
          {notice}
        </p>
      )}

      {/* ------------------------------------------------------------ forms */}
      {formMode !== "closed" && services ? (
        <AppointmentForm
          idToken={idToken}
          services={services.services}
          defaultDate={date}
          initial={formMode === "edit" ? editing : null}
          onSaved={() => {
            setFormMode("closed");
            setEditing(null);
            setNotice("Cita guardada.");
            setReloadToken((token) => token + 1);
          }}
          onCancel={() => {
            setFormMode("closed");
            setEditing(null);
          }}
        />
      ) : (
        <button
          type="button"
          onClick={() => {
            setEditing(null);
            setFormMode("create");
          }}
          className="min-h-[44px] touch-manipulation rounded-full bg-gold px-5 py-2.5 text-sm font-medium text-ink transition-colors hover:bg-gold-light"
        >
          + Nueva cita
        </button>
      )}

      {/* ------------------------------------------------------------ listado */}
      <section className="space-y-3">
        <h2 className="flex items-baseline gap-2">
          <span className="font-serif text-lg text-paper">Citas del día</span>
          <span className="font-mono text-xs tabular-nums text-gold">
            {confirmed.length}
          </span>
        </h2>

        {loading ? (
          <p className="rounded-2xl border border-gold/20 bg-ink-raise p-4 text-sm text-paper/50">
            Cargando agenda…
          </p>
        ) : appointments.length === 0 ? (
          <p className="rounded-2xl border border-gold/20 bg-ink-raise p-4 text-sm text-paper/50">
            No hay citas para este día.
          </p>
        ) : (
          <ul className="space-y-3">
            {appointments.map((appointment) => {
              // Cancelada: se elimina del listado dejando su hueco reservado.
              if (appointment.status === "cancelled") {
                return (
                  <li
                    key={appointment.id}
                    aria-hidden="true"
                    className="min-h-[96px] rounded-2xl border border-dashed border-white/10"
                  />
                );
              }

              const isPast =
                Date.parse(appointment.startAt) +
                  appointment.durationMinutes * 60000 <
                now;
              return (
                <li
                  key={appointment.id}
                  className="space-y-2.5 rounded-2xl border border-gold/20 bg-ink-raise p-4"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-medium tabular-nums text-gold-light">
                      {formatTime(appointment.startAt)}
                    </span>
                    <span className="min-w-0 text-sm text-paper/80">
                      {serviceLabel(appointment.serviceId)}
                      {appointment.addonIds.length > 0 &&
                        ` + ${appointment.addonIds.map(serviceLabel).join(" + ")}`}
                    </span>
                    <span className="font-mono text-xs tabular-nums text-paper/40">
                      {appointment.durationMinutes} min
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs ${STATUS_BADGES.confirmed}`}
                    >
                      Confirmada
                    </span>
                    <span className="rounded-full border border-white/15 bg-white/5 px-2 py-0.5 text-xs text-paper/60">
                      {SOURCE_LABELS[appointment.source] ?? appointment.source}
                    </span>
                    {isPast && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs ${STATUS_BADGES[appointment.attendance]}`}
                      >
                        {ATTENDANCE_LABELS[appointment.attendance]}
                      </span>
                    )}
                  </div>

                  <p className="min-w-0 break-words text-sm text-paper/60">
                    {appointment.customerName} · {appointment.customerPhone}
                  </p>

                  <div className="flex flex-wrap gap-2 text-sm">
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(appointment);
                        setFormMode("edit");
                      }}
                      className="min-h-[40px] touch-manipulation rounded-full border border-white/20 px-4 py-1.5 text-paper/80 transition-colors hover:bg-white/10 hover:text-paper"
                    >
                      Modificar
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (
                          window.confirm(
                            "¿Cancelar esta cita? Se liberará su horario.",
                          )
                        ) {
                          void runAction(
                            () => cancelAppointment(idToken, appointment.id),
                            "Cita cancelada y horario liberado.",
                          );
                        }
                      }}
                      className="min-h-[40px] touch-manipulation rounded-full border border-red-400/40 px-4 py-1.5 text-red-300 transition-colors hover:bg-red-500/15"
                    >
                      Cancelar
                    </button>

                    {isPast && (
                      <span className="flex items-center gap-2 text-xs text-paper/50">
                        Asistencia:
                        <button
                          type="button"
                          aria-pressed={appointment.attendance === "attended"}
                          onClick={() =>
                            void runAction(
                              () => setAttendance(idToken, appointment.id, "attended"),
                              "Asistencia registrada.",
                            )
                          }
                          className={`min-h-[32px] touch-manipulation rounded-full px-3 py-1 transition-colors ${
                            appointment.attendance === "attended"
                              ? "bg-sky-400 font-medium text-ink"
                              : "border border-white/20 text-paper/70 hover:bg-white/10 hover:text-paper"
                          }`}
                        >
                          Asistió
                        </button>
                        <button
                          type="button"
                          aria-pressed={appointment.attendance === "no_show"}
                          onClick={() =>
                            void runAction(
                              () => setAttendance(idToken, appointment.id, "no_show"),
                              "Asistencia registrada.",
                            )
                          }
                          className={`min-h-[32px] touch-manipulation rounded-full px-3 py-1 transition-colors ${
                            appointment.attendance === "no_show"
                              ? "bg-red-400 font-medium text-ink"
                              : "border border-white/20 text-paper/70 hover:bg-white/10 hover:text-paper"
                          }`}
                        >
                          No asistió
                        </button>
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* --------------------------------------------------------- pendientes */}
      {pastAppointments.length > 0 && (
        <section className="rounded-2xl border border-gold/20 bg-ink-raise p-4 text-sm">
          <h2 className="font-medium text-paper">Asistencia de este día</h2>
          <p className="mt-1 text-paper/60">
            {pastAppointments.length} cita
            {pastAppointments.length > 1 ? "s" : ""} terminada
            {pastAppointments.length > 1 ? "s" : ""}, {pendingAttendance.length} sin
            marcar. La asistencia solo se registra en citas ya terminadas.
          </p>
        </section>
      )}
    </div>
  );
}
