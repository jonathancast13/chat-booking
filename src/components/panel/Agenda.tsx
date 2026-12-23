"use client";

import { useEffect, useState } from "react";
import { Sparkle } from "@/components/brand/Sparkle";
import {
  CalendarDays,
  CheckCheck,
  Clock,
  Pencil,
  Plus,
  Trash,
  Users,
} from "@/components/icons";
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
  confirmed: "status-tag status-tag-confirmed",
  attended: "status-tag status-tag-attended",
  no_show: "status-tag status-tag-no_show",
  pending: "status-tag",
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
}

interface MonthData {
  month: string;
  appointments: Appointment[];
  /** Instante en que se cargó el mes: base para "cita terminada". */
  now: number;
}

export function Agenda({ idToken }: Props) {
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

  // Resumen del mes (tarjetas superiores): mismos datos ya cargados.
  const monthActive = monthAppointments.filter((a) => a.status === "confirmed");
  const monthAttended = monthActive.filter((a) => a.attendance === "attended").length;
  const monthMissed = monthActive.filter((a) => a.attendance === "no_show").length;
  const monthPending = monthActive.filter(
    (a) =>
      a.attendance === "pending" &&
      Date.parse(a.startAt) + a.durationMinutes * 60000 < now,
  ).length;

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
    <div>
      {/* ---------------------------------------------------------- cabecera */}
      <div className="dashboard-heading">
        <div>
          <span className="eyebrow">Cada cita, un momento especial</span>
          <h1>Tu agenda, en calma.</h1>
          <p>Organiza tu día y cuida cada detalle.</p>
        </div>
        {formMode === "closed" && (
          <button
            type="button"
            onClick={() => {
              setEditing(null);
              setFormMode("create");
            }}
            className="btn btn-dark"
          >
            <Plus size={17} /> Nueva cita
          </button>
        )}
      </div>

      {/* ------------------------------------------------------- estadísticas */}
      <section id="estadisticas" className="stats-grid" aria-label="Resumen del mes">
        <div>
          <CalendarDays />
          <span>Citas del día</span>
          <strong>{confirmed.length}</strong>
          <small>{dayLabel(date)}</small>
        </div>
        <div>
          <Users />
          <span>Reservas activas</span>
          <strong>{monthActive.length}</strong>
          <small>En el mes visible</small>
        </div>
        <div>
          <CheckCheck />
          <span>Asistencia registrada</span>
          <strong>{monthAttended}</strong>
          <small>
            {monthMissed} no asistieron · {monthPending} pendientes
          </small>
        </div>
      </section>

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
      <div className="agenda-card mt-4 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-serif text-lg text-ink">{dayLabel(date)}</p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => selectDate(addDays(date, -1))}
              className="btn btn-outline min-h-[44px] px-3"
              aria-label="Día anterior"
            >
              <span aria-hidden="true">←</span>
              <span className="hidden sm:inline">Anterior</span>
            </button>
            <input
              type="date"
              value={date}
              onChange={(event) => selectDate(event.target.value)}
              className="field m-0 min-h-[44px] max-w-[11rem] text-center"
              aria-label="Elegir fecha"
            />
            <button
              type="button"
              onClick={() => selectDate(addDays(date, 1))}
              className="btn btn-outline min-h-[44px] px-3"
              aria-label="Día siguiente"
            >
              <span className="hidden sm:inline">Siguiente</span>
              <span aria-hidden="true">→</span>
            </button>
          </div>
        </div>
      </div>

      {pendingAttendance.length > 0 && (
        <p role="status" className="notice notice-warning mt-4">
          {pendingAttendance.length} cita{pendingAttendance.length > 1 ? "s" : ""} de
          este día pasada{pendingAttendance.length > 1 ? "s" : ""} sin marcar
          asistencia.
        </p>
      )}

      {error && (
        <p role="alert" className="notice notice-error mt-4">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="notice notice-success mt-4">
          {notice}
        </p>
      )}

      {/* ------------------------------------------------------------ forms */}
      {formMode !== "closed" && services ? (
        <div className="mt-4">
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
        </div>
      ) : null}

      {/* ------------------------------------------------------------ listado */}
      <section className="agenda-card mt-4" aria-labelledby="citas-titulo">
        <div className="agenda-heading">
          <div>
            <h2 id="citas-titulo">Agenda del estudio</h2>
            <p>{dayLabel(date)}</p>
          </div>
          <span className="status-tag status-tag-confirmed">
            {confirmed.length} confirmada{confirmed.length === 1 ? "" : "s"}
          </span>
        </div>

        {loading ? (
          <p className="p-5 text-sm text-muted">Cargando agenda…</p>
        ) : appointments.length === 0 ? (
          <div className="empty-agenda">
            <Sparkle size={30} />
            <h3>Un día por escribir</h3>
            <p>No hay citas para esta fecha. Crea una nueva cita o consulta otro día.</p>
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setFormMode("create");
              }}
              className="text-link"
            >
              Crear la primera cita <Plus size={16} />
            </button>
          </div>
        ) : (
          <ul>
            {appointments.map((appointment) => {
              // Cancelada: se elimina del listado dejando su hueco reservado.
              if (appointment.status === "cancelled") {
                return (
                  <li
                    key={appointment.id}
                    aria-hidden="true"
                    className="min-h-[96px] border-b border-border"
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
                  className="appointment-row"
                >
                  <div className="appointment-time">
                    <Clock />
                    <strong>{formatTime(appointment.startAt)}</strong>
                  </div>

                  <div className="appointment-person">
                    <h3>{appointment.customerName}</h3>
                    <p>
                      {serviceLabel(appointment.serviceId)}
                      {appointment.addonIds.length > 0 &&
                        ` + ${appointment.addonIds.map(serviceLabel).join(" + ")}`}
                    </p>
                    <span>{appointment.customerPhone}</span>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <span className={STATUS_BADGES.confirmed}>Confirmada</span>
                      <span className="status-tag">
                        {SOURCE_LABELS[appointment.source] ?? appointment.source}
                      </span>
                      {isPast && (
                        <span className={STATUS_BADGES[appointment.attendance]}>
                          {ATTENDANCE_LABELS[appointment.attendance]}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="appointment-actions">
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(appointment);
                        setFormMode("edit");
                      }}
                      className="btn btn-outline min-h-[40px] px-3 py-1.5"
                    >
                      <Pencil size={15} /> Modificar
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
                      className="btn btn-outline min-h-[40px] border-destructive/40 px-3 py-1.5 text-destructive hover:bg-destructive/10"
                    >
                      <Trash size={15} /> Cancelar
                    </button>

                    {isPast && (
                      <div className="flex w-full flex-wrap items-center gap-2 pt-1 text-xs text-muted">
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
                              ? "status-tag-attended font-medium"
                              : "border border-border text-ink hover:bg-secondary"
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
                              ? "status-tag-no_show font-medium"
                              : "border border-border text-ink hover:bg-secondary"
                          }`}
                        >
                          No asistió
                        </button>
                      </div>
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
        <section className="agenda-card mt-4 p-5 text-sm">
          <h2 className="font-medium text-ink">Asistencia de este día</h2>
          <p className="mt-1 text-muted">
            {pastAppointments.length} cita
            {pastAppointments.length > 1 ? "s" : ""} terminada
            {pastAppointments.length > 1 ? "s" : ""}, {pendingAttendance.length} sin
            marcar. La asistencia solo se registra en citas ya terminadas.
          </p>
        </section>
      )}

      <p className="dashboard-policy">
        Margen entre citas: 10 min. Cambios y cancelaciones con 12 h de
        antelación; fuera de plazo requieren revisión de la dueña.
      </p>
    </div>
  );
}
