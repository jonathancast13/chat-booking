"use client";

import { useEffect, useRef, useState } from "react";
import type { Appointment, AvailabilitySlot } from "@/shared/types";
import type { ServicesResponse } from "@/lib/api";
import { createAppointment, fetchAvailability, updateAppointment } from "@/lib/api";

type Service = ServicesResponse["services"][number];

const TIME_ZONE = "Europe/Madrid";

function madridDateKey(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}

function formatSlotTime(iso: string): string {
  return new Intl.DateTimeFormat("es-ES", {
    timeZone: TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

interface Props {
  idToken: string;
  services: Service[];
  defaultDate: string;
  /** Cita a editar; si es null se crea una nueva. */
  initial?: Appointment | null;
  onSaved: () => void;
  onCancel: () => void;
}

/**
 * Formulario de cita del panel: crear o modificar. Consulta la disponibilidad
 * real (DynamoDB) para ofrecer solo huecos libres y revalida al guardar.
 */
export function AppointmentForm({
  idToken,
  services,
  defaultDate,
  initial,
  onSaved,
  onCancel,
}: Props) {
  const baseServices = services.filter((s) => s.kind === "base");
  const addonServices = services.filter((s) => s.kind === "addon");

  const [serviceId, setServiceId] = useState(initial?.serviceId ?? baseServices[0]?.id ?? "");
  const [addonIds, setAddonIds] = useState<string[]>(initial?.addonIds ?? []);
  const [date, setDate] = useState(
    initial ? madridDateKey(initial.startAt) : defaultDate,
  );
  const [startAt, setStartAt] = useState(initial?.startAt ?? "");
  const [customerName, setCustomerName] = useState(initial?.customerName ?? "");
  const [customerPhone, setCustomerPhone] = useState(initial?.customerPhone ?? "");
  const [slotsData, setSlotsData] = useState<{
    key: string;
    slots: AvailabilitySlot[];
  }>({ key: "", slots: [] });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const errorRef = useRef<HTMLParagraphElement>(null);
  // Solo los errores de envío mueven el foco: los de fondo (disponibilidad)
  // no deben robarlo mientras la usuaria edita un campo.
  const focusErrorRef = useRef(false);

  useEffect(() => {
    if (error && focusErrorRef.current) {
      focusErrorRef.current = false;
      errorRef.current?.focus();
    }
  }, [error]);

  // Aviso si se abandona la página con el formulario abierto (sin guardar).
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const slotsKey = `${date}|${serviceId}|${addonIds.join(",")}`;

  useEffect(() => {
    if (!serviceId || !date) return;
    let cancelled = false;
    fetchAvailability({ date, serviceId, addonIds })
      .then((response) => {
        if (!cancelled) setSlotsData({ key: slotsKey, slots: response.slots });
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "No se pudo consultar la agenda. Inténtalo de nuevo.",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [date, serviceId, addonIds, slotsKey]);

  // Carga derivada (sin setState síncrono en el efecto): mientras la clave
  // actual no coincida con la respuesta, se muestra "consultando" y vacío.
  const slots = slotsData.key === slotsKey ? slotsData.slots : [];
  const slotsLoading = Boolean(serviceId && date) && slotsData.key !== slotsKey;

  function toggleAddon(addonId: string) {
    setAddonIds((current) =>
      current.includes(addonId)
        ? current.filter((id) => id !== addonId)
        : [...current, addonId],
    );
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    focusErrorRef.current = true;
    if (!startAt) {
      setError("Elige un horario disponible.");
      return;
    }
    setBusy(true);
    try {
      if (initial) {
        await updateAppointment(
          idToken,
          initial.id,
          { customerName, customerPhone, serviceId, addonIds, startAt },
          crypto.randomUUID(),
        );
      } else {
        await createAppointment(idToken, {
          customerName,
          customerPhone,
          serviceId,
          addonIds,
          startAt,
          idempotencyKey: crypto.randomUUID(),
          source: "manual",
        });
      }
      onSaved();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No se pudo guardar la cita. Inténtalo de nuevo.",
      );
    } finally {
      setBusy(false);
    }
  }

  // Al editar, mantiene el horario actual aunque ya no aparezca en la lista.
  const slotOptions = slots.some((slot) => slot.startAt === startAt)
    ? slots
    : startAt
      ? [{ startAt, durationMinutes: 0 }, ...slots]
      : slots;

  const fieldClass =
    "mt-2 min-h-[44px] w-full rounded-xl border border-gold/30 bg-ink px-3.5 py-2.5 text-sm text-paper placeholder:text-paper/40";
  const labelClass =
    "block text-[0.8rem] text-paper/60";

  return (
    <form
      onSubmit={submit}
      className="space-y-4 rounded-2xl border border-gold/25 bg-ink-raise p-4 sm:p-5"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-2xl text-paper">
          {initial ? "Modificar cita" : "Nueva cita"}
        </h2>
        <button
          type="button"
          onClick={onCancel}
          className="min-h-[40px] touch-manipulation rounded-full px-3 py-1.5 text-sm text-paper/60 transition-colors hover:text-paper"
        >
          Cancelar
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          <span className={labelClass}>Nombre</span>
          <input
            required
            name="nombre"
            autoComplete="name"
            value={customerName}
            onChange={(event) => setCustomerName(event.target.value)}
            className={fieldClass}
          />
        </label>
        <label className="block text-sm">
          <span className={labelClass}>Teléfono</span>
          <input
            required
            name="telefono"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={customerPhone}
            onChange={(event) => setCustomerPhone(event.target.value)}
            placeholder="600 123 456…"
            className={fieldClass}
          />
        </label>
        <label className="block text-sm">
          <span className={labelClass}>Servicio</span>
          <select
            value={serviceId}
            name="servicio"
            onChange={(event) => setServiceId(event.target.value)}
            className={fieldClass}
          >
            {baseServices.map((service) => (
              <option key={service.id} value={service.id}>
                {service.name} ({service.durationMinutes} min)
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          <span className={labelClass}>Fecha</span>
          <input
            type="date"
            required
            name="fecha"
            value={date}
            onChange={(event) => {
              setDate(event.target.value);
              setStartAt("");
            }}
            className={fieldClass}
          />
        </label>
      </div>

      {addonServices.length > 0 && (
        <fieldset className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
          <legend className="mb-1 text-[0.8rem] text-paper/60">
            Complementos
          </legend>
          {addonServices.map((addon) => (
            <label
              key={addon.id}
              className="flex min-h-[36px] cursor-pointer items-center gap-2 text-paper/70"
            >
              <input
                type="checkbox"
                name="complemento"
                checked={addonIds.includes(addon.id)}
                onChange={() => toggleAddon(addon.id)}
                className="size-4 accent-gold"
              />
              {addon.name} (+{addon.durationMinutes} min)
            </label>
          ))}
        </fieldset>
      )}

      <label className="block text-sm">
        <span className={labelClass}>
          Horario {slotsLoading ? "(consultando…)" : ""}
        </span>
        <select
          required
          value={startAt}
          name="horario"
          onChange={(event) => setStartAt(event.target.value)}
          className={fieldClass}
        >
          <option value="">
            {slots.length === 0 ? "Sin huecos libres" : "Elige un hueco"}
          </option>
          {slotOptions.map((slot) => (
            <option key={slot.startAt} value={slot.startAt}>
              {formatSlotTime(slot.startAt)}
            </option>
          ))}
        </select>
      </label>

      {error && (
        <p
          ref={errorRef}
          tabIndex={-1}
          role="alert"
          className="rounded-xl border border-red-400/40 bg-red-500/10 px-3 py-2 text-sm text-red-100"
        >
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={busy}
        className="min-h-[48px] w-full touch-manipulation rounded-full bg-gold px-4 text-sm font-medium text-ink transition-colors hover:bg-gold-light disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
      >
        {busy ? "Guardando…" : initial ? "Guardar cambios" : "Crear cita"}
      </button>
    </form>
  );
}
