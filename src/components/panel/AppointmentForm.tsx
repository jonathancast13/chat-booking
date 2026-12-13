"use client";

import { useEffect, useState } from "react";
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
          setError(err instanceof Error ? err.message : "No se pudo consultar la agenda.");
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
      setError(err instanceof Error ? err.message : "No se pudo guardar la cita.");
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

  return (
    <form
      onSubmit={submit}
      className="space-y-4 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm"
    >
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">
          {initial ? "Modificar cita" : "Nueva cita"}
        </h2>
        <button
          type="button"
          onClick={onCancel}
          className="text-sm text-neutral-500 hover:text-neutral-900"
        >
          Cancelar
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          <span className="text-neutral-600">Nombre</span>
          <input
            required
            value={customerName}
            onChange={(event) => setCustomerName(event.target.value)}
            className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-neutral-500 focus:outline-none"
          />
        </label>
        <label className="block text-sm">
          <span className="text-neutral-600">Teléfono</span>
          <input
            required
            value={customerPhone}
            onChange={(event) => setCustomerPhone(event.target.value)}
            placeholder="600 123 456"
            className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-neutral-500 focus:outline-none"
          />
        </label>
        <label className="block text-sm">
          <span className="text-neutral-600">Servicio</span>
          <select
            value={serviceId}
            onChange={(event) => setServiceId(event.target.value)}
            className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-neutral-500 focus:outline-none"
          >
            {baseServices.map((service) => (
              <option key={service.id} value={service.id}>
                {service.name} ({service.durationMinutes} min)
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          <span className="text-neutral-600">Fecha</span>
          <input
            type="date"
            required
            value={date}
            onChange={(event) => {
              setDate(event.target.value);
              setStartAt("");
            }}
            className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-neutral-500 focus:outline-none"
          />
        </label>
      </div>

      {addonServices.length > 0 && (
        <div className="flex flex-wrap gap-3 text-sm">
          {addonServices.map((addon) => (
            <label key={addon.id} className="flex items-center gap-2 text-neutral-600">
              <input
                type="checkbox"
                checked={addonIds.includes(addon.id)}
                onChange={() => toggleAddon(addon.id)}
              />
              {addon.name} (+{addon.durationMinutes} min)
            </label>
          ))}
        </div>
      )}

      <label className="block text-sm">
        <span className="text-neutral-600">
          Horario {slotsLoading ? "(consultando…)" : ""}
        </span>
        <select
          required
          value={startAt}
          onChange={(event) => setStartAt(event.target.value)}
          className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-neutral-500 focus:outline-none"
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
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
      )}

      <button
        type="submit"
        disabled={busy}
        className="rounded-lg bg-neutral-900 px-4 py-2 text-sm text-white disabled:opacity-50"
      >
        {busy ? "Guardando…" : initial ? "Guardar cambios" : "Crear cita"}
      </button>
    </form>
  );
}
