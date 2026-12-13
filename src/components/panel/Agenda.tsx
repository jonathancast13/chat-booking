"use client";

import { useEffect, useState } from "react";
import { SERVICES, type Weekday } from "@/shared/config/salon";
import type { Appointment } from "@/shared/types";
import {
  cancelAppointment,
  fetchServices,
  listAppointments,
  setAttendance,
  type ServicesResponse,
} from "@/lib/api";
import { AppointmentForm } from "./AppointmentForm";

/**
 * Agenda del panel: navegación por día, listado de citas (con origen y
 * asistencia), creación/modificación/cancelación y registro de asistencia
 * de citas terminadas. Todas las acciones pasan por la API protegida
 * (JWT de Cognito validado en el servidor); el navegador no toca DynamoDB.
 */

const WEEKDAY_LABELS: Record<Weekday, string> = {
  mon: "lunes",
  tue: "martes",
  wed: "miércoles",
  thu: "jueves",
  fri: "viernes",
  sat: "sábado",
  sun: "domingo",
};

/** Suma días a una fecha local YYYY-MM-DD (aritmética en UTC, sin DST). */
function addDays(dateKey: string, days: number): string {
  const base = Date.parse(`${dateKey}T00:00:00Z`);
  return new Date(base + days * 24 * 3600 * 1000).toISOString().slice(0, 10);
}

function todayKey(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Madrid",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function dayLabel(dateKey: string): string {
  const weekday = weekdayKey(dateKey);
  const formatted = new Intl.DateTimeFormat("es-ES", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(`${dateKey}T12:00:00Z`));
  return `${WEEKDAY_LABELS[weekday]} ${formatted}`;
}

function weekdayKey(dateKey: string): Weekday {
  const keys: Weekday[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
  const index = new Date(`${dateKey}T12:00:00Z`).getUTCDay();
  return keys[index];
}

function formatTime(iso: string): string {
  return new Intl.DateTimeFormat("es-ES", {
    timeZone: "Europe/Madrid",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

function serviceLabel(id: string): string {
  return SERVICES.find((s) => s.id === id)?.name ?? id;
}

const STATUS_BADGES: Record<string, string> = {
  confirmed: "bg-emerald-100 text-emerald-800",
  cancelled: "bg-neutral-200 text-neutral-600",
  attended: "bg-sky-100 text-sky-800",
  no_show: "bg-red-100 text-red-700",
  pending: "bg-amber-100 text-amber-800",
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

interface DayData {
  date: string;
  appointments: Appointment[];
  /** Instante en que se cargó el día: base para "cita terminada". */
  now: number;
}

export function Agenda({ idToken, onSignOut }: Props) {
  const [date, setDate] = useState(todayKey());
  const [services, setServices] = useState<ServicesResponse | null>(null);
  const [dayData, setDayData] = useState<DayData | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [formMode, setFormMode] = useState<"closed" | "create" | "edit">("closed");
  const [editing, setEditing] = useState<Appointment | null>(null);

  useEffect(() => {
    let cancelled = false;
    listAppointments(idToken, date, date)
      .then((response) => {
        if (!cancelled) {
          // `now` se captura aquí (callback), nunca durante el render.
          setDayData({ date, appointments: response.appointments, now: Date.now() });
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "No se pudo leer la agenda.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [idToken, date, reloadToken]);

  useEffect(() => {
    fetchServices()
      .then(setServices)
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "No se pudieron cargar los servicios.");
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
      setError(err instanceof Error ? err.message : "La operación no se completó.");
    }
  }

  // Carga derivada: sin setState síncrono en efectos.
  const loaded = dayData?.date === date;
  const appointments = loaded ? dayData.appointments : [];
  const now = loaded ? dayData.now : 0;
  const loading = !loaded;

  /** Solo se registra asistencia de citas terminadas (regla del piloto). */
  const pastAppointments = appointments.filter(
    (a) =>
      a.status === "confirmed" &&
      Date.parse(a.startAt) + a.durationMinutes * 60000 < now,
  );
  const pendingAttendance = pastAppointments.filter((a) => a.attendance === "pending");

  return (
    <div className="space-y-4">
      {/* ---------------------------------------------------------- cabecera */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold">Agenda</h1>
        <div className="flex items-center gap-3 text-sm">
          <span className="text-neutral-500">Destellos Nails</span>
          <button
            type="button"
            onClick={onSignOut}
            className="rounded-full border border-neutral-300 px-3 py-1 hover:bg-neutral-100"
          >
            Cerrar sesión
          </button>
        </div>
      </header>

      {/* ------------------------------------------------------ navegación */}
      <div className="flex items-center justify-between rounded-xl border border-neutral-200 bg-white p-3 shadow-sm">
        <button
          type="button"
          onClick={() => setDate((current) => addDays(current, -1))}
          className="rounded-lg px-3 py-1 text-sm hover:bg-neutral-100"
          aria-label="Día anterior"
        >
          ← Anterior
        </button>
        <div className="text-center">
          <p className="font-medium capitalize">{dayLabel(date)}</p>
          <input
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
            className="mt-1 rounded border border-neutral-200 px-2 py-1 text-xs text-neutral-500"
            aria-label="Elegir fecha"
          />
        </div>
        <button
          type="button"
          onClick={() => setDate((current) => addDays(current, 1))}
          className="rounded-lg px-3 py-1 text-sm hover:bg-neutral-100"
          aria-label="Día siguiente"
        >
          Siguiente →
        </button>
      </div>

      {pendingAttendance.length > 0 && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          {pendingAttendance.length} cita{pendingAttendance.length > 1 ? "s" : ""} de
          este día pasada{pendingAttendance.length > 1 ? "s" : ""} sin marcar
          asistencia.
        </p>
      )}

      {error && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
      )}
      {notice && (
        <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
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
          className="rounded-lg bg-neutral-900 px-4 py-2 text-sm text-white"
        >
          + Nueva cita
        </button>
      )}

      {/* ------------------------------------------------------------ listado */}
      <section className="space-y-3">
        <h2 className="text-sm font-medium text-neutral-500">
          Citas del día ({appointments.length})
        </h2>

        {loading ? (
          <p className="rounded-xl border border-neutral-200 bg-white p-4 text-sm text-neutral-400">
            Cargando agenda…
          </p>
        ) : appointments.length === 0 ? (
          <p className="rounded-xl border border-neutral-200 bg-white p-4 text-sm text-neutral-500">
            No hay citas para este día.
          </p>
        ) : (
          <ul className="space-y-3">
            {appointments.map((appointment) => {
              const isPast =
                Date.parse(appointment.startAt) +
                  appointment.durationMinutes * 60000 <
                now;
              const editable = appointment.status === "confirmed";
              return (
                <li
                  key={appointment.id}
                  className="space-y-2 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">
                      {formatTime(appointment.startAt)}
                    </span>
                    <span className="text-sm text-neutral-600">
                      {serviceLabel(appointment.serviceId)}
                      {appointment.addonIds.length > 0 &&
                        ` + ${appointment.addonIds.map(serviceLabel).join(" + ")}`}
                    </span>
                    <span className="text-xs text-neutral-400">
                      {appointment.durationMinutes} min
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs ${STATUS_BADGES[appointment.status]}`}
                    >
                      {appointment.status === "confirmed" ? "Confirmada" : "Cancelada"}
                    </span>
                    <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs text-neutral-600">
                      {SOURCE_LABELS[appointment.source] ?? appointment.source}
                    </span>
                    {isPast && appointment.status === "confirmed" && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs ${STATUS_BADGES[appointment.attendance]}`}
                      >
                        {ATTENDANCE_LABELS[appointment.attendance]}
                      </span>
                    )}
                  </div>

                  <p className="text-sm text-neutral-600">
                    {appointment.customerName} · {appointment.customerPhone}
                  </p>

                  <div className="flex flex-wrap gap-2 text-sm">
                    {editable && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setEditing(appointment);
                            setFormMode("edit");
                          }}
                          className="rounded-lg border border-neutral-300 px-3 py-1 hover:bg-neutral-100"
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
                          className="rounded-lg border border-red-200 px-3 py-1 text-red-600 hover:bg-red-50"
                        >
                          Cancelar
                        </button>
                      </>
                    )}

                    {isPast && appointment.status === "confirmed" && (
                      <span className="flex items-center gap-2 text-xs text-neutral-500">
                        Asistencia:
                        <button
                          type="button"
                          onClick={() =>
                            void runAction(
                              () => setAttendance(idToken, appointment.id, "attended"),
                              "Asistencia registrada.",
                            )
                          }
                          className={`rounded-full px-2 py-0.5 ${
                            appointment.attendance === "attended"
                              ? "bg-sky-600 text-white"
                              : "border border-neutral-300 hover:bg-neutral-100"
                          }`}
                        >
                          Asistió
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void runAction(
                              () => setAttendance(idToken, appointment.id, "no_show"),
                              "Asistencia registrada.",
                            )
                          }
                          className={`rounded-full px-2 py-0.5 ${
                            appointment.attendance === "no_show"
                              ? "bg-red-600 text-white"
                              : "border border-neutral-300 hover:bg-neutral-100"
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
        <section className="rounded-xl border border-neutral-200 bg-white p-4 text-sm shadow-sm">
          <h2 className="font-medium">Asistencia de este día</h2>
          <p className="mt-1 text-neutral-500">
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
