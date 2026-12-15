import { addDaysToDateKey } from "@/domain/schedule";
import { isoWithOffset, localDateKey, zonedToUtc } from "@/domain/timezone";
import {
  CANCEL_MIN_LEAD_HOURS,
  SALON_TIMEZONE,
  SERVICES,
  type SalonService,
} from "@/shared/config/salon";
import { normalizePhone } from "@/shared/phone";
import {
  customerNameSchema,
  localDateSchema,
  phoneSchema,
} from "@/shared/schemas";
import type { Appointment, AvailabilitySlot, ChatMessage } from "@/shared/types";
import {
  cancelReservationCore,
  createReservationCore,
  getAvailabilityCore,
  updateReservationCore,
  type AvailabilityResult,
  type BookingOutcome,
  type CreateReservationParams,
  type UpdateReservationParams,
} from "../booking/core";
import * as repo from "../repository/db";
import { logInfo, metric } from "../logger";

/**
 * Asistente de reservas por reglas (sin IA) — modo básico de reserva.
 *
 * Se usa como respaldo cuando Bedrock no está disponible (p. ej. límites de
 * cuota de cuentas nuevas). Detecta intenciones (saludo, servicios, horarios,
 * disponibilidad, reservar, cancelar, cambiar) y guía un flujo paso a paso
 * con el MISMO backend validado que usa Bedrock (`booking/core` + repositorio):
 * solo se confirma lo que quedó guardado y nunca se promete un hueco sin
 * comprobarlo. El estado del flujo se persiste en DynamoDB (ítem CHAT#/FLOW),
 * nunca en memoria: un reinicio de Lambda no pierde el flujo.
 */

// --------------------------------------------------------------- estado

export type FallbackFlow =
  | {
      mode: "reserve";
      step: "service" | "date" | "time" | "name" | "phone";
      serviceId?: string;
      dateKey?: string;
      time?: string;
      name?: string;
    }
  | { mode: "availability"; step: "service" | "date"; serviceId?: string }
  | { mode: "cancel"; step: "phone" | "pick"; phone?: string; candidates?: string[] }
  | {
      mode: "change";
      step: "phone" | "pick" | "date" | "time";
      phone?: string;
      appointmentId?: string;
      candidates?: string[];
      dateKey?: string;
    };

/** Backend validado que usa el asistente (inyectable para tests). */
export interface FallbackBackend {
  getAvailability(params: {
    date: string;
    serviceId: string;
    addonIds: string[];
  }): Promise<BookingOutcome<AvailabilityResult>>;
  createReservation(
    params: CreateReservationParams,
  ): Promise<BookingOutcome<{ appointment: Appointment; replay: boolean }>>;
  updateReservation(
    params: UpdateReservationParams,
  ): Promise<BookingOutcome<{ appointment: Appointment }>>;
  cancelReservation(params: {
    appointmentId: string;
    customerPhone?: string;
  }): Promise<BookingOutcome<{ appointment: Appointment; alreadyCancelled: boolean }>>;
  listAppointments(fromDateKey: string, toDateKey: string): Promise<Appointment[]>;
  getAppointment(id: string): Promise<Appointment | null>;
  loadFlow(conversationId: string): Promise<unknown>;
  saveFlow(conversationId: string, flow: unknown): Promise<void>;
}

/** Implementación real: `booking/core` + repositorio DynamoDB. */
const defaultBackend: FallbackBackend = {
  getAvailability: (params) => getAvailabilityCore(params),
  createReservation: (params) => createReservationCore(params),
  updateReservation: (params) => updateReservationCore(params),
  cancelReservation: (params) =>
    cancelReservationCore({ ...params, actor: "chat" }),
  listAppointments: (fromDateKey, toDateKey) =>
    repo.listAppointments(fromDateKey, toDateKey),
  getAppointment: (id) => repo.getAppointment(id),
  loadFlow: (conversationId) => repo.loadChatFlow(conversationId),
  saveFlow: (conversationId, flow) => repo.saveChatFlow(conversationId, flow),
};

// -------------------------------------------------------------- utilidades

/** Minúsculas + NFC: conserva ñ y acentos (para fechas y nombres). */
function normalize(text: string): string {
  return text.toLowerCase().normalize("NFC").trim();
}

/** Versión plegada (sin acentos ni ñ, sin puntuación de borde) para casar palabras clave. */
function fold(text: string): string {
  return normalize(text)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "");
}

function todayKey(): string {
  return localDateKey(new Date(), SALON_TIMEZONE);
}

/** "mañana" | "pasado mañana" | YYYY-MM-DD | dd/mm[/yyyy] → clave local. */
function parseDateKey(text: string): string | undefined {
  const lower = normalize(text);
  if (/\bpasado ma[ñn]?ana\b/.test(lower)) return addDaysToDateKey(todayKey(), 2);
  if (/\bma[ñn]?ana\b/.test(lower)) return addDaysToDateKey(todayKey(), 1);

  const iso = /(\d{4})-(\d{2})-(\d{2})/.exec(lower);
  if (iso) {
    const key = `${iso[1]}-${iso[2]}-${iso[3]}`;
    return localDateSchema.safeParse(key).success ? key : undefined;
  }

  const dmy = /\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/.exec(lower);
  if (dmy) {
    const year = dmy[3]
      ? dmy[3].length === 2
        ? `20${dmy[3]}`
        : dmy[3]
      : todayKey().slice(0, 4);
    const key = `${year}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
    return localDateSchema.safeParse(key).success ? key : undefined;
  }
  return undefined;
}

/** "10:30" | "10.30" | "a las 10" | "10 horas" → "HH:MM". */
function parseTime(text: string): string | undefined {
  const lower = fold(text);
  const explicit = /\b(\d{1,2})[:.h](\d{2})\b/.exec(lower);
  if (explicit) {
    const h = Number(explicit[1]);
    const m = Number(explicit[2]);
    if (h < 24 && m < 60) return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  }
  const hourOnly = /\b(?:a las |las )?(\d{1,2})\s*(?:hs?|horas?)?\b/.exec(lower);
  if (hourOnly) {
    const h = Number(hourOnly[1]);
    if (h < 24) return `${String(h).padStart(2, "0")}:00`;
  }
  return undefined;
}

function findService(text: string): SalonService | undefined {
  const lower = fold(text);
  const keywords: Array<[string, string]> = [
    ["semipermanente", "manicura-semipermanente"],
    ["manicura basica", "manicura-basica"],
    ["basica", "manicura-basica"],
    ["retirada", "retirada-esmalte-semipermanente"],
    ["extension", "extension-unas"],
    ["relleno", "relleno-unas"],
    ["nail art", "nail-art-sencillo"],
  ];
  for (const [keyword, id] of keywords) {
    if (lower.includes(keyword)) return SERVICES.find((s) => s.id === id);
  }
  return undefined;
}

function serviceList(): string {
  return SERVICES.map(
    (s) =>
      `• ${s.name} — ${s.durationMinutes} min${s.kind === "addon" ? " (complemento)" : ""}`,
  ).join("\n");
}

function formatSlots(slots: AvailabilitySlot[], limit = 6): string {
  const formatter = new Intl.DateTimeFormat("es-ES", {
    timeZone: SALON_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
  });
  const shown = slots
    .slice(0, limit)
    .map((slot) => formatter.format(new Date(slot.startAt)));
  const suffix = slots.length > limit ? `… (+${slots.length - limit} más)` : "";
  return `${shown.join(", ")}${suffix}`;
}

function formatDateLabel(dateKey: string): string {
  return new Intl.DateTimeFormat("es-ES", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date(`${dateKey}T12:00:00Z`));
}

function formatTimeLabel(iso: string): string {
  return new Intl.DateTimeFormat("es-ES", {
    timeZone: SALON_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

function startAtOf(dateKey: string, time: string): string {
  return isoWithOffset(zonedToUtc(dateKey, time, SALON_TIMEZONE), SALON_TIMEZONE);
}

function bookingSummary(appointment: Appointment): string {
  const service = SERVICES.find((s) => s.id === appointment.serviceId);
  const addons = appointment.addonIds
    .map((id) => SERVICES.find((s) => s.id === id)?.name)
    .filter(Boolean);
  return [
    `✅ Cita confirmada: ${service?.name ?? appointment.serviceId}${addons.length ? ` + ${addons.join(" + ")}` : ""}`,
    `📅 ${formatDateLabel(localDateKey(new Date(appointment.startAt), SALON_TIMEZONE))} a las ${formatTimeLabel(appointment.startAt)} (${appointment.durationMinutes} min)`,
    `👤 ${appointment.customerName} · ${appointment.customerPhone}`,
  ].join("\n");
}

/** Citas futuras del teléfono con al menos 12 h de antelación. */
async function upcomingByPhone(
  backend: FallbackBackend,
  phone: string,
): Promise<Appointment[]> {
  const from = todayKey();
  const to = addDaysToDateKey(from, 30);
  const normalized = normalizePhone(phone);
  const leadMs = CANCEL_MIN_LEAD_HOURS * 3600 * 1000;
  return (await backend.listAppointments(from, to)).filter(
    (a) =>
      a.status === "confirmed" &&
      a.customerPhone === normalized &&
      Date.parse(a.startAt) - Date.now() >= leadMs,
  );
}

function numberedCitations(candidates: Appointment[]): string {
  return candidates
    .map(
      (a, i) =>
        `${i + 1}. ${formatDateLabel(localDateKey(new Date(a.startAt), SALON_TIMEZONE))} a las ${formatTimeLabel(a.startAt)} — ${SERVICES.find((s) => s.id === a.serviceId)?.name ?? a.serviceId}`,
    )
    .join("\n");
}

function pickIndex(text: string, total: number): number | undefined {
  const match = /\d+/.exec(fold(text));
  if (!match) return undefined;
  const index = Number(match[0]) - 1;
  return index >= 0 && index < total ? index : undefined;
}

const HELP = [
  "Puedo ayudarte con:",
  "• “reservar” — pedir cita paso a paso",
  "• “disponibilidad” — ver huecos libres",
  "• “servicios” — catálogo y duraciones",
  "• “horario” — días y horas de apertura",
  "• “cancelar” o “cambiar” — con tu teléfono",
].join("\n");

const GREETING =
  "¡Hola! Soy el asistente de Destellos Nails 🌸 (modo básico de reserva). Puedo resolver dudas sobre servicios y horarios, y ayudarte a reservar, cambiar o cancelar tu cita. ¿En qué te ayudo?";

const SERVICE_QUESTION =
  "¿Qué servicio te apetece?\n" +
  serviceList() +
  '\nEscribe el nombre (p. ej. "semipermanente").';

// ------------------------------------------------------------- flujo paso

async function handleStep(
  flow: FallbackFlow,
  conversationId: string,
  text: string,
  userCount: number,
  backend: FallbackBackend,
): Promise<string> {
  const lower = fold(text);

  // Abortar cualquier flujo.
  if (ABORT_RE.test(lower)) {
    await backend.saveFlow(conversationId, null);
    return "Vale, lo dejo aquí. Escribe “reservar”, “disponibilidad” o “ayuda” cuando quieras.";
  }

  if (flow.mode === "reserve") return reserveStep(flow, conversationId, text, userCount, backend);
  if (flow.mode === "availability") return availabilityStep(flow, conversationId, text, backend);
  if (flow.mode === "cancel") return cancelStep(flow, conversationId, text, backend);
  return changeStep(flow, conversationId, text, backend);
}

async function reserveStep(
  flow: Extract<FallbackFlow, { mode: "reserve" }>,
  conversationId: string,
  text: string,
  userCount: number,
  backend: FallbackBackend,
): Promise<string> {
  switch (flow.step) {
    case "service": {
      const service = findService(text);
      if (!service) return `No reconozco ese servicio.\n\n${SERVICE_QUESTION}`;
      flow.serviceId = service.id;
      flow.step = "date";
      await backend.saveFlow(conversationId, flow);
      return `Perfecto: ${service.name} (${service.durationMinutes} min). ¿Para qué día? (p. ej. "mañana", "15/12" o "${todayKey()}"; domingo cerrado)`;
    }
    case "date": {
      const dateKey = parseDateKey(text);
      if (!dateKey) {
        return "No he entendido la fecha. Escribe “mañana”, “pasado mañana”, “15/12” o “2026-12-15”.";
      }
      const slots = await availabilityFor(backend, dateKey, flow.serviceId!);
      if (slots.length === 0) {
        return `Ese día no tengo huecos (${formatDateLabel(dateKey)}). Prueba con otro día (lun–sáb; domingo cerrado).`;
      }
      flow.dateKey = dateKey;
      flow.step = "time";
      await backend.saveFlow(conversationId, flow);
      return `¿A qué hora el ${formatDateLabel(dateKey)}? Escribe la hora (p. ej. "10:30").`;
    }
    case "time": {
      const time = parseTime(text);
      if (!time) return 'No he entendido la hora. Escribe algo como "10:30".';
      const startAt = startAtOf(flow.dateKey!, time);
      const slots = await availabilityFor(backend, flow.dateKey!, flow.serviceId!);
      if (!slots.some((s) => s.startAt === startAt)) {
        return `A las ${time} no hay hueco el ${formatDateLabel(flow.dateKey!)}. Disponibles:\n${formatSlots(slots)}\n\n¿Elige otra hora?`;
      }
      flow.time = time;
      flow.step = "name";
      await backend.saveFlow(conversationId, flow);
      return "Perfecto. ¿Tu nombre?";
    }
    case "name": {
      const parsed = customerNameSchema.safeParse(text);
      if (!parsed.success) {
        return "Necesito un nombre (mínimo 2 letras) para la reserva.";
      }
      flow.name = parsed.data;
      flow.step = "phone";
      await backend.saveFlow(conversationId, flow);
      return "Y un teléfono de contacto (solo lo usamos para esta cita).";
    }
    case "phone": {
      const parsed = phoneSchema.safeParse(text);
      if (!parsed.success) {
        return "Ese teléfono no parece válido (solo dígitos, espacios o +). Prueba otra vez.";
      }
      const startAt = startAtOf(flow.dateKey!, flow.time!);
      // Se limpia el flujo ANTES de escribir: si el guardado falla o no
      // confirma, nunca queda nada a medias ni se reutiliza estado.
      await backend.saveFlow(conversationId, null);
      const result = await backend.createReservation({
        customerName: flow.name!,
        customerPhone: parsed.data,
        serviceId: flow.serviceId!,
        addonIds: [],
        startAt,
        source: "chat",
        // Determinista por turno: un reintento devuelve la misma cita (replay)
        // y un reintento posterior a una cancelación crea una cita nueva.
        idempotencyKey: `${conversationId}:fallback:${userCount}:${startAt}`,
      });
      if (!result.ok) {
        return `No se ha podido guardar la cita: ${result.failure.message} (no está confirmada).`;
      }
      return `${bookingSummary(result.value.appointment)}\n\n¡Nos vemos en Destellos Nails! 🌸`;
    }
  }
}

async function availabilityStep(
  flow: Extract<FallbackFlow, { mode: "availability" }>,
  conversationId: string,
  text: string,
  backend: FallbackBackend,
): Promise<string> {
  if (flow.step === "service") {
    const service = findService(text);
    if (!service) return `¿Para qué servicio?\n${SERVICE_QUESTION}`;
    flow.serviceId = service.id;
    flow.step = "date";
    await backend.saveFlow(conversationId, flow);
    return "¿Para qué día? (p. ej. “mañana” o “15/12”)";
  }
  const dateKey = parseDateKey(text);
  if (!dateKey) {
    return "No he entendido la fecha. Escribe “mañana”, “15/12” o “2026-12-15”.";
  }
  await backend.saveFlow(conversationId, null);
  return availabilityReply(backend, dateKey, flow.serviceId!);
}

async function cancelStep(
  flow: Extract<FallbackFlow, { mode: "cancel" }>,
  conversationId: string,
  text: string,
  backend: FallbackBackend,
): Promise<string> {
  if (flow.step === "phone") {
    const parsed = phoneSchema.safeParse(text);
    if (!parsed.success) {
      return "Escribe el teléfono con el que reservaste (p. ej. 600 123 456).";
    }
    flow.phone = parsed.data;
    const candidates = await upcomingByPhone(backend, parsed.data);
    if (candidates.length === 0) {
      await backend.saveFlow(conversationId, null);
      return "No he encontrado citas futuras con ese teléfono (con más de 12 h de antelación).";
    }
    if (candidates.length === 1) {
      return finishCancel(flow, conversationId, candidates[0], backend);
    }
    flow.candidates = candidates.map((a) => a.id);
    flow.step = "pick";
    await backend.saveFlow(conversationId, flow);
    return `Tienes ${candidates.length} citas. ¿Cuál cancelo?\n${numberedCitations(candidates)}\nResponde con el número.`;
  }

  const index = pickIndex(text, flow.candidates?.length ?? 0);
  if (index === undefined) {
    return "Responde con el número de la cita que quieres cancelar.";
  }
  const appointment = await backend.getAppointment(flow.candidates![index]);
  if (!appointment) {
    await backend.saveFlow(conversationId, null);
    return "Esa cita ya no existe.";
  }
  return finishCancel(flow, conversationId, appointment, backend);
}

async function finishCancel(
  flow: Extract<FallbackFlow, { mode: "cancel" }>,
  conversationId: string,
  appointment: Appointment,
  backend: FallbackBackend,
): Promise<string> {
  // La política (teléfono + 12 h) la valida el backend en la cancelación.
  await backend.saveFlow(conversationId, null);
  const result = await backend.cancelReservation({
    appointmentId: appointment.id,
    customerPhone: flow.phone,
  });
  if (!result.ok) return `No se ha podido cancelar: ${result.failure.message}`;
  const service = SERVICES.find((s) => s.id === appointment.serviceId);
  return `❌ Cita cancelada: ${service?.name ?? appointment.serviceId}, ${formatDateLabel(localDateKey(new Date(appointment.startAt), SALON_TIMEZONE))} a las ${formatTimeLabel(appointment.startAt)}. El hueco queda liberado.`;
}

async function changeStep(
  flow: Extract<FallbackFlow, { mode: "change" }>,
  conversationId: string,
  text: string,
  backend: FallbackBackend,
): Promise<string> {
  switch (flow.step) {
    case "phone": {
      const parsed = phoneSchema.safeParse(text);
      if (!parsed.success) {
        return "Escribe el teléfono con el que reservaste (p. ej. 600 123 456).";
      }
      flow.phone = parsed.data;
      const candidates = await upcomingByPhone(backend, parsed.data);
      if (candidates.length === 0) {
        await backend.saveFlow(conversationId, null);
        return "No he encontrado citas futuras con ese teléfono (con más de 12 h de antelación).";
      }
      if (candidates.length === 1) {
        flow.appointmentId = candidates[0].id;
        flow.step = "date";
        await backend.saveFlow(conversationId, flow);
        return "¿Para qué día la mueves? (p. ej. “mañana” o “15/12”)";
      }
      flow.candidates = candidates.map((a) => a.id);
      flow.step = "pick";
      await backend.saveFlow(conversationId, flow);
      return `Tienes ${candidates.length} citas. ¿Cuál cambias?\n${numberedCitations(candidates)}\nResponde con el número.`;
    }
    case "pick": {
      const index = pickIndex(text, flow.candidates?.length ?? 0);
      if (index === undefined) {
        return "Responde con el número de la cita que quieres cambiar.";
      }
      flow.appointmentId = flow.candidates![index];
      flow.step = "date";
      await backend.saveFlow(conversationId, flow);
      return "¿Para qué día la mueves? (p. ej. “mañana” o “15/12”)";
    }
    case "date": {
      const dateKey = parseDateKey(text);
      if (!dateKey) {
        return "No he entendido la fecha. Escribe “mañana”, “15/12” o “2026-12-15”.";
      }
      flow.dateKey = dateKey;
      flow.step = "time";
      await backend.saveFlow(conversationId, flow);
      return `¿A qué hora el ${formatDateLabel(dateKey)}?`;
    }
    case "time": {
      const time = parseTime(text);
      if (!time) return 'No he entendido la hora. Escribe algo como "10:30".';
      const appointment = await backend.getAppointment(flow.appointmentId!);
      if (!appointment) {
        await backend.saveFlow(conversationId, null);
        return "Esa cita ya no existe.";
      }
      const startAt = startAtOf(flow.dateKey!, time);
      await backend.saveFlow(conversationId, null);
      const result = await backend.updateReservation({
        appointmentId: appointment.id,
        actor: "chat",
        customerPhone: flow.phone,
        patch: { startAt },
      });
      if (!result.ok) {
        const slots = await availabilityFor(
          backend,
          flow.dateKey!,
          appointment.serviceId,
          appointment.addonIds,
        );
        return `No se ha podido cambiar la cita: ${result.failure.message}${slots.length ? `\n\nDisponibles el ${formatDateLabel(flow.dateKey!)}:\n${formatSlots(slots)}` : ""}`;
      }
      return `🔁 Cita cambiada: ${bookingSummary(result.value.appointment)}`;
    }
  }
}

// ------------------------------------------------------------- respuestas

async function availabilityFor(
  backend: FallbackBackend,
  dateKey: string,
  serviceId: string,
  addonIds: string[] = [],
): Promise<AvailabilitySlot[]> {
  const result = await backend.getAvailability({ date: dateKey, serviceId, addonIds });
  return result.ok ? result.value.slots : [];
}

async function availabilityReply(
  backend: FallbackBackend,
  dateKey: string,
  serviceId: string,
): Promise<string> {
  const service = SERVICES.find((s) => s.id === serviceId);
  const slots = await availabilityFor(backend, dateKey, serviceId);
  if (slots.length === 0) {
    return `No hay huecos el ${formatDateLabel(dateKey)} para ${service?.name ?? serviceId}. Prueba con otro día (lun–sáb; domingo cerrado).`;
  }
  return `Huecos el ${formatDateLabel(dateKey)} para ${service?.name ?? serviceId}:\n${formatSlots(slots)}\n\n¿Te reserva alguno? Escribe "reservar" y te lo preparo.`;
}

// ------------------------------------------------------------- intenciones

function detectIntent(lower: string): string | null {
  // El saludo solo gana si el mensaje no contiene otra intención
  // («hola, quiero reservar…» es una reserva, no un saludo).
  const greeting = /^(hola|buenas|buenos dias|buenas tardes|buenas noches|hey|oye|que tal)\b/.test(
    lower,
  );
  if (lower.includes("cancel")) return "cancel";
  if (/\b(cambiar|cambio|modificar|modifica|mover|reprogramar)\b/.test(lower)) return "change";
  // "reserv*": sin \b final para casar también "reservar"/"reserva".
  if (/reserv|\bcita|\bturno|agendar|pedir hora/.test(lower)) return "reserve";
  if (/\b(servicios?|que ofrecen|catalogo|que hacen)\b/.test(lower)) return "services";
  if (/\b(horario|abren|cierran|a que hora|horas de apertura)\b/.test(lower)) return "hours";
  if (/\b(disponibilidad|huecos?|libres?|libre|agenda)\b/.test(lower)) return "availability";
  if (/\b(ayuda|help|que sabes hacer)\b/.test(lower)) return "help";
  return greeting ? "greeting" : null;
}

/** Patrón de abandono de un flujo («no», «mejor no», «olvidalo», …). */
const ABORT_RE = /^(no|nada|cancela|cancelar esto|olvidalo|mejor no|para)\b/;

// ------------------------------------------- prefiltro de datos (recuperación)

/** Datos de una reserva ya dados por el usuario (para reconstruir el flujo). */
interface ReserveData {
  serviceId?: string;
  dateKey?: string;
  time?: string;
  name?: string;
  phone?: string;
}

/**
 * Extrae de los mensajes del usuario los datos ya dados (servicio, día, hora,
 * nombre, teléfono) para reconstruir un flujo tras un cambio de modo (p. ej.
 * Bedrock atendió unas preguntas y el modo básico otras). Un mismo mensaje
 * puede aportar varios datos.
 *
 * El nombre solo se toma de mensajes que no aportaron ningún otro dato (o con
 * la forma «me llamo X»); y para no confundir fechas con horas se eliminan los
 * fragmentos tipo fecha antes de buscar la hora («15/12» no es «15:00»).
 */
function prefill(messages: ChatMessage[]): ReserveData {
  const data: ReserveData = {};
  for (const message of messages) {
    if (message.role !== "user") continue;
    const text = message.content;

    const dateKey = parseDateKey(text);
    if (dateKey) data.dateKey ??= dateKey;

    // Sin fragmentos de fecha: «mañana», «2026-12-28» o «15/12» no son horas.
    const withoutDates = text
      .replace(/\d{4}-\d{2}-\d{2}/g, " ")
      .replace(/\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b/g, " ")
      .replace(/\bpasado ma[ñn]?ana\b/gi, " ")
      .replace(/\bma[ñn]?ana\b/gi, " ");
    const time = parseTime(withoutDates);
    if (time) data.time ??= time;

    const service = findService(text);
    if (service) data.serviceId ??= service.id;

    let phoneFromMessage = false;
    if (data.phone === undefined) {
      // Candidatos: números con separadores; se descartan fechas (2026-12-28).
      for (const match of text.match(/\+?\d[\d\s.-]{5,}/g) ?? []) {
        const candidate = match.trim();
        if (parseDateKey(candidate)) continue;
        const phone = phoneSchema.safeParse(candidate);
        if (phone.success) {
          data.phone = phone.data;
          phoneFromMessage = true;
          break;
        }
      }
    }

    if (data.name === undefined) {
      const explicit = /(?:me llamo|soy|mi nombre es)\s+([a-záéíóúñü ]{2,40})/i.exec(text);
      if (explicit) {
        data.name = explicit[1].trim();
      } else if (!dateKey && !time && !service && !phoneFromMessage) {
        const lower = fold(text);
        const looksLikeName =
          text.trim().length <= 30 &&
          !/\d/.test(text) &&
          !detectIntent(lower) &&
          !ABORT_RE.test(lower);
        if (looksLikeName) data.name = text.trim();
      }
    }
  }
  return data;
}

/**
 * Procesa el último mensaje del usuario con el asistente por reglas y
 * devuelve la respuesta. El estado del flujo vive en DynamoDB (ítem
 * CHAT#/FLOW), no en memoria: sobrevive a reinicios de Lambda.
 *
 * Si no hay flujo activo se reconstruye desde el historial: los disparadores
 * de intención antiguos cuentan (p. ej. «reservar» lo atendió Bedrock y la
 * respuesta llega aquí) y los datos ya dados se reutilizan.
 */
export async function runFallbackChat(
  conversationId: string,
  messages: ChatMessage[],
  backend: FallbackBackend = defaultBackend,
): Promise<string> {
  const lastUser = [...messages].reverse().find((m) => m.role === "user");
  if (!lastUser) return GREETING;
  const text = lastUser.content;
  const lower = fold(text);
  // Conteo de turnos: hace determinista la clave de idempotencia de reservas.
  const userCount = messages.filter((m) => m.role === "user").length;

  const existing = (await backend.loadFlow(conversationId)) as FallbackFlow | null;
  if (existing) return handleStep(existing, conversationId, text, userCount, backend);

  // Último mensaje del usuario con intención de flujo (incluye el actual).
  const userIndexes = messages
    .map((m, i) => (m.role === "user" ? i : -1))
    .filter((i) => i >= 0);
  let triggerIndex = -1;
  for (let k = userIndexes.length - 1; k >= 0; k--) {
    const intent = detectIntent(fold(messages[userIndexes[k]].content));
    if (intent === "reserve" || intent === "availability" || intent === "cancel" || intent === "change") {
      triggerIndex = userIndexes[k];
      break;
    }
  }
  const intent =
    triggerIndex >= 0
      ? detectIntent(fold(messages[triggerIndex].content))
      : detectIntent(lower);
  const window = messages.slice(Math.max(triggerIndex, 0));

  switch (intent) {
    case "greeting":
      return GREETING;
    case "help":
      return HELP;
    case "services":
      return `Catálogo Destellos Nails:\n${serviceList()}\n\nLa manicura básica y la semipermanente son los más pedidos 😉`;
    case "hours":
      return "Horario:\n• Lunes a viernes: 10:00–19:00\n• Sábado: 10:00–14:00\n• Domingo: cerrado\n\nEntre citas dejamos 10 min de margen. Los cambios y cancelaciones se piden con al menos 12 horas de antelación.";
    case "reserve":
      return startReserve(window, conversationId, userCount, backend);
    case "availability":
      return startAvailability(window, conversationId, backend);
    case "cancel":
      return startCancel(window, conversationId, backend);
    case "change":
      return startChange(window, conversationId, backend);
    default:
      return `No estoy seguro de entender eso.\n\n${HELP}`;
  }
}

/** Arranca (o completa) la reserva con los datos ya dados en `window`. */
async function startReserve(
  window: ChatMessage[],
  conversationId: string,
  userCount: number,
  backend: FallbackBackend,
): Promise<string> {
  const data = prefill(window);
  const { phone, ...flowData } = data;
  if (!data.serviceId) {
    await backend.saveFlow(conversationId, {
      mode: "reserve",
      step: "service",
      ...flowData,
    } satisfies FallbackFlow);
    return `¡Vamos a reservar! 🌸\n\n${SERVICE_QUESTION}`;
  }
  const service = SERVICES.find((s) => s.id === data.serviceId)!;
  if (!data.dateKey) {
    await backend.saveFlow(conversationId, {
      mode: "reserve",
      step: "date",
      ...flowData,
    } satisfies FallbackFlow);
    return `Perfecto: ${service.name} (${service.durationMinutes} min). ¿Para qué día? (p. ej. "mañana", "15/12" o "${todayKey()}"; domingo cerrado)`;
  }
  if (!data.time) {
    await backend.saveFlow(conversationId, {
      mode: "reserve",
      step: "time",
      ...flowData,
    } satisfies FallbackFlow);
    return `¿A qué hora el ${formatDateLabel(data.dateKey)}? Escribe la hora (p. ej. "10:30").`;
  }
  if (!data.name) {
    await backend.saveFlow(conversationId, {
      mode: "reserve",
      step: "name",
      ...flowData,
    } satisfies FallbackFlow);
    return "Perfecto. ¿Tu nombre?";
  }
  if (!phone) {
    await backend.saveFlow(conversationId, {
      mode: "reserve",
      step: "phone",
      ...flowData,
    } satisfies FallbackFlow);
    return "Y un teléfono de contacto (solo lo usamos para esta cita).";
  }
  // Todos los datos: se crea directamente (mismo camino validado que el paso).
  await backend.saveFlow(conversationId, null);
  return finishReserve(
    {
      serviceId: data.serviceId,
      dateKey: data.dateKey,
      time: data.time,
      name: data.name,
      phone,
    },
    conversationId,
    userCount,
    backend,
  );
}

/** Crea la reserva validada; solo se confirma si quedó guardada. */
async function finishReserve(
  data: { serviceId: string; dateKey: string; time: string; name: string; phone: string },
  conversationId: string,
  userCount: number,
  backend: FallbackBackend,
): Promise<string> {
  const startAt = startAtOf(data.dateKey, data.time);
  const result = await backend.createReservation({
    customerName: data.name,
    customerPhone: data.phone,
    serviceId: data.serviceId,
    addonIds: [],
    startAt,
    source: "chat",
    // Determinista por turno: un reintento devuelve la misma cita (replay)
    // y un reintento posterior a una cancelación crea una cita nueva.
    idempotencyKey: `${conversationId}:fallback:${userCount}:${startAt}`,
  });
  if (!result.ok) {
    return `No se ha podido guardar la cita: ${result.failure.message} (no está confirmada).`;
  }
  return `${bookingSummary(result.value.appointment)}\n\n¡Nos vemos en Destellos Nails! 🌸`;
}

/** Arranca (o completa) la consulta de disponibilidad. */
async function startAvailability(
  window: ChatMessage[],
  conversationId: string,
  backend: FallbackBackend,
): Promise<string> {
  const data = prefill(window);
  if (!data.serviceId) {
    await backend.saveFlow(conversationId, {
      mode: "availability",
      step: "service",
    } satisfies FallbackFlow);
    return `Te enseño los huecos libres.\n\n${SERVICE_QUESTION}`;
  }
  if (!data.dateKey) {
    await backend.saveFlow(conversationId, {
      mode: "availability",
      step: "date",
      serviceId: data.serviceId,
    } satisfies FallbackFlow);
    return "¿Para qué día? (p. ej. “mañana” o “15/12”)";
  }
  return availabilityReply(backend, data.dateKey, data.serviceId);
}

/** Arranca (o continúa) la cancelación con el teléfono ya dado. */
async function startCancel(
  window: ChatMessage[],
  conversationId: string,
  backend: FallbackBackend,
): Promise<string> {
  const data = prefill(window);
  const flow: Extract<FallbackFlow, { mode: "cancel" }> = {
    mode: "cancel",
    step: "phone",
  };
  if (!data.phone) {
    await backend.saveFlow(conversationId, flow);
    return "Claro, para cancelar dime el teléfono con el que reservaste.";
  }
  return cancelStep({ ...flow, phone: data.phone }, conversationId, data.phone, backend);
}

/** Arranca (o continúa) el cambio con el teléfono ya dado. */
async function startChange(
  window: ChatMessage[],
  conversationId: string,
  backend: FallbackBackend,
): Promise<string> {
  const data = prefill(window);
  const flow: Extract<FallbackFlow, { mode: "change" }> = {
    mode: "change",
    step: "phone",
  };
  if (!data.phone) {
    await backend.saveFlow(conversationId, flow);
    return "Para cambiar la cita dime primero el teléfono con el que reservaste.";
  }
  return changeStep({ ...flow, phone: data.phone }, conversationId, data.phone, backend);
}

/** Métrica del modo básico (sin datos personales). */
export function logFallback(conversationId: string): void {
  metric("ChatRequests", 1, { operation: "chat", result: "fallback" });
  logInfo("chat_modo_basico", { conversationId });
}
