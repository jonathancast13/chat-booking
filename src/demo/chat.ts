import { randomUUID } from "node:crypto";
import {
  dayQuickReplies,
  followUpQuickReplies,
  pickQuickReplies,
  serviceQuickReplies,
  slotQuickReplies,
  STARTER_QUICK_REPLIES,
} from "@/domain/chat-options";
import { addDaysToDateKey, SALON_SCHEDULE } from "@/domain/schedule";
import { isoWithOffset, localDateKey, zonedToUtc } from "@/domain/timezone";
import { SERVICES, type SalonService } from "@/shared/config/salon";
import { customerNameSchema, localDateSchema, phoneSchema } from "@/shared/schemas";
import { normalizePhone } from "@/shared/phone";
import type { Appointment, AvailabilitySlot, ChatMessage, ChatQuickReply } from "@/shared/types";
import * as store from "./store";

/**
 * Asistente de demo en español con reglas (sin Bedrock, sin AWS).
 *
 * Sustituye al chat real ÚNICAMENTE cuando NEXT_PUBLIC_DEMO_MODE=true.
 * Detecta intenciones (saludo, servicios, horarios, disponibilidad,
 * reservar, cancelar, cambiar) y guía un flujo de reserva por pasos.
 * Aplica las mismas reglas que el chat real: solo se confirma lo que quedó
 * guardado en el store y nunca se promete un hueco sin comprobarlo.
 * Las opciones rápidas (botones) son las mismas que en el chat real.
 */

/** Respuesta del asistente demo con sus opciones rápidas (botones). */
export interface DemoReply {
  reply: string;
  quickReplies?: ChatQuickReply[];
}

// --------------------------------------------------------------- estado

type Flow =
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

function flows(): Map<string, Flow> {
  const key = "__destellosDemoChatFlows";
  const global = globalThis as Record<string, unknown>;
  if (!global[key]) global[key] = new Map<string, Flow>();
  return global[key] as Map<string, Flow>;
}

/** Máximo de mensajes en el historial del servidor (igual que el backend real). */
const HISTORY_LIMIT = 30;

function historyStore(): Map<string, ChatMessage[]> {
  const key = "__destellosDemoChatHistory";
  const global = globalThis as Record<string, unknown>;
  if (!global[key]) global[key] = new Map<string, ChatMessage[]>();
  return global[key] as Map<string, ChatMessage[]>;
}

/** Añade un mensaje al historial de la conversación (máx. 30, con recorte). */
export function appendDemoHistory(conversationId: string, message: ChatMessage): void {
  const store = historyStore();
  const list = [...(store.get(conversationId) ?? []), message];
  store.set(conversationId, list.length > HISTORY_LIMIT ? list.slice(-HISTORY_LIMIT) : list);
}

/** Historial guardado del servidor (para pruebas y paridad de contrato). */
export function getDemoHistory(conversationId: string): ChatMessage[] {
  return [...(historyStore().get(conversationId) ?? [])];
}

// ------------------------------------------------------------- utilidades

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
  return localDateKey(new Date(), SALON_SCHEDULE.timezone);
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
    timeZone: SALON_SCHEDULE.timezone,
    hour: "2-digit",
    minute: "2-digit",
  });
  const shown = slots.slice(0, limit).map((slot) =>
    formatter.format(new Date(slot.startAt)),
  );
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
    timeZone: SALON_SCHEDULE.timezone,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

function startAtOf(dateKey: string, time: string): string {
  return isoWithOffset(zonedToUtc(dateKey, time, SALON_SCHEDULE.timezone), SALON_SCHEDULE.timezone);
}

function availabilityFor(dateKey: string, serviceId: string, addonIds: string[] = []) {
  const result = store.getAvailability({ date: dateKey, serviceId, addonIds });
  return result.ok ? result.value.slots : [];
}

/** Última disponibilidad consultada por conversación (para los botones). */
const lastAvailability = new Map<
  string,
  { dateKey: string; serviceId: string; slots: AvailabilitySlot[] }
>();

function availabilityReply(conversationId: string, dateKey: string, serviceId: string): string {
  const service = SERVICES.find((s) => s.id === serviceId);
  const slots = availabilityFor(dateKey, serviceId);
  lastAvailability.set(conversationId, { dateKey, serviceId, slots });
  if (slots.length === 0) {
    return `No hay huecos el ${formatDateLabel(dateKey)} para ${service?.name ?? serviceId}. Prueba con otro día (lun–sáb; domingo cerrado).`;
  }
  return `Huecos el ${formatDateLabel(dateKey)} para ${service?.name ?? serviceId}:\n${formatSlots(slots)}\n\n¿Te reserva alguno? Elige un hueco o escribe "reservar" y te lo preparo.`;
}

function bookingSummary(appointment: Appointment): string {
  const service = SERVICES.find((s) => s.id === appointment.serviceId);
  const addons = appointment.addonIds
    .map((id) => SERVICES.find((s) => s.id === id)?.name)
    .filter(Boolean);
  return [
    `✅ Cita confirmada: ${service?.name ?? appointment.serviceId}${addons.length ? ` + ${addons.join(" + ")}` : ""}`,
    `📅 ${formatDateLabel(localDateKey(new Date(appointment.startAt), SALON_SCHEDULE.timezone))} a las ${formatTimeLabel(appointment.startAt)} (${appointment.durationMinutes} min)`,
    `👤 ${appointment.customerName} · ${appointment.customerPhone}`,
  ].join("\n");
}

/** Citas futuras del teléfono con al menos 12 h de antelación. */
function upcomingByPhone(phone: string): Appointment[] {
  const { from, to } = store.upcomingDateRange(30);
  const normalized = normalizePhone(phone);
  const leadMs = 12 * 3600 * 1000;
  return store
    .listAppointments(from, to)
    .filter(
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
        `${i + 1}. ${formatDateLabel(localDateKey(new Date(a.startAt), SALON_SCHEDULE.timezone))} a las ${formatTimeLabel(a.startAt)} — ${SERVICES.find((s) => s.id === a.serviceId)?.name ?? a.serviceId}`,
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
  "¡Hola! Soy el asistente de Destellos Nails 🌸 (modo demo). Puedo resolver dudas sobre servicios y horarios, y ayudarte a reservar, cambiar o cancelar tu cita. ¿En qué te ayudo?";

const SERVICE_QUESTION =
  "¿Qué servicio te apetece?\n" +
  serviceList() +
  '\nEscribe el nombre (p. ej. "semipermanente").';

// ------------------------------------------------------------- flujo paso

function handleStep(flow: Flow, conversationId: string, text: string): string {
  const lower = fold(text);

  // Abortar cualquier flujo.
  if (/^(no|nada|cancela|cancelar esto|olvidalo|mejor no|para)\b/.test(lower)) {
    flows().delete(conversationId);
    return "Vale, lo dejo aquí. Escribe “reservar”, “disponibilidad” o “ayuda” cuando quieras.";
  }

  if (flow.mode === "reserve") return reserveStep(flow, conversationId, text);
  if (flow.mode === "availability") return availabilityStep(flow, conversationId, text);
  if (flow.mode === "cancel") return cancelStep(flow, conversationId, text);
  return changeStep(flow, conversationId, text);
}

function reserveStep(
  flow: Extract<Flow, { mode: "reserve" }>,
  conversationId: string,
  text: string,
): string {
  switch (flow.step) {
    case "service": {
      const service = findService(text);
      if (!service) return `No reconozco ese servicio.\n\n${SERVICE_QUESTION}`;
      flow.serviceId = service.id;
      flow.step = "date";
      flows().set(conversationId, flow);
      return `Perfecto: ${service.name} (${service.durationMinutes} min). ¿Para qué día? (p. ej. "mañana", "15/12" o "2026-12-15"; domingo cerrado)`;
    }
    case "date": {
      const dateKey = parseDateKey(text);
      if (!dateKey) return "No he entendido la fecha. Escribe “mañana”, “pasado mañana”, “15/12” o “2026-12-15”.";
      if (availabilityFor(dateKey, flow.serviceId!).length === 0) {
        return `Ese día no tengo huecos (${formatDateLabel(dateKey)}). Prueba con otro día (lun–sáb; domingo cerrado).`;
      }
      flow.dateKey = dateKey;
      flow.step = "time";
      flows().set(conversationId, flow);
      return `¿A qué hora el ${formatDateLabel(dateKey)}? Escribe la hora (p. ej. "10:30").`;
    }
    case "time": {
      const time = parseTime(text);
      if (!time) return 'No he entendido la hora. Escribe algo como "10:30".';
      const startAt = startAtOf(flow.dateKey!, time);
      const slots = availabilityFor(flow.dateKey!, flow.serviceId!);
      if (!slots.some((s) => s.startAt === startAt)) {
        return `A las ${time} no hay hueco el ${formatDateLabel(flow.dateKey!)}. Disponibles:\n${formatSlots(slots)}\n\n¿Elige otra hora?`;
      }
      flow.time = time;
      flow.step = "name";
      flows().set(conversationId, flow);
      return "Perfecto. ¿Tu nombre?";
    }
    case "name": {
      const parsed = customerNameSchema.safeParse(text);
      if (!parsed.success) return "Necesito un nombre (mínimo 2 letras) para la reserva.";
      flow.name = parsed.data;
      flow.step = "phone";
      flows().set(conversationId, flow);
      return "Y un teléfono de contacto (solo lo usamos para esta cita).";
    }
    case "phone": {
      const parsed = phoneSchema.safeParse(text);
      if (!parsed.success) return "Ese teléfono no parece válido (solo dígitos, espacios o +). Prueba otra vez.";
      const startAt = startAtOf(flow.dateKey!, flow.time!);
      const result = store.createAppointment({
        customerName: flow.name!,
        customerPhone: parsed.data,
        serviceId: flow.serviceId!,
        addonIds: [],
        startAt,
        source: "chat",
        idempotencyKey: randomUUID(),
      });
      if (!result.ok) {
        flows().delete(conversationId);
        return `No se ha podido guardar la cita: ${result.failure.message} (no está confirmada).`;
      }
      flows().delete(conversationId);
      return `${bookingSummary(result.value.appointment)}\n\n¡Nos vemos en Destellos Nails! 🌸`;
    }
  }
}

function availabilityStep(
  flow: Extract<Flow, { mode: "availability" }>,
  conversationId: string,
  text: string,
): string {
  if (flow.step === "service") {
    const service = findService(text);
    if (!service) return `¿Para qué servicio?\n${SERVICE_QUESTION}`;
    flow.serviceId = service.id;
    flow.step = "date";
    flows().set(conversationId, flow);
    return "¿Para qué día? (p. ej. “mañana” o “15/12”)";
  }
  const dateKey = parseDateKey(text);
  if (!dateKey) return "No he entendido la fecha. Escribe “mañana”, “15/12” o “2026-12-15”.";
  flows().delete(conversationId);
  return availabilityReply(conversationId, dateKey, flow.serviceId!);
}

function cancelStep(
  flow: Extract<Flow, { mode: "cancel" }>,
  conversationId: string,
  text: string,
): string {
  if (flow.step === "phone") {
    const parsed = phoneSchema.safeParse(text);
    if (!parsed.success) return "Escribe el teléfono con el que reservaste (p. ej. 600 123 456).";
    flow.phone = parsed.data;
    const candidates = upcomingByPhone(parsed.data);
    if (candidates.length === 0) {
      flows().delete(conversationId);
      return "No he encontrado citas futuras con ese teléfono (con más de 12 h de antelación).";
    }
    if (candidates.length === 1) {
      return finishCancel(flow, conversationId, candidates[0]);
    }
    flow.candidates = candidates.map((a) => a.id);
    flow.step = "pick";
    flows().set(conversationId, flow);
    return `Tienes ${candidates.length} citas. ¿Cuál cancelo?\n${numberedCitations(candidates)}\nResponde con el número.`;
  }

  const index = pickIndex(text, flow.candidates?.length ?? 0);
  if (index === undefined) return "Responde con el número de la cita que quieres cancelar.";
  const appointment = store.getAppointment(flow.candidates![index]);
  if (!appointment) {
    flows().delete(conversationId);
    return "Esa cita ya no existe.";
  }
  return finishCancel(flow, conversationId, appointment);
}

function finishCancel(
  flow: Extract<Flow, { mode: "cancel" }>,
  conversationId: string,
  appointment: Appointment,
): string {
  const policy = store.checkChatPolicy(appointment, flow.phone);
  if (policy) {
    flows().delete(conversationId);
    return policy.message;
  }
  const result = store.cancelAppointment(appointment.id);
  flows().delete(conversationId);
  if (!result.ok) return `No se ha podido cancelar: ${result.failure.message}`;
  const service = SERVICES.find((s) => s.id === appointment.serviceId);
  return `❌ Cita cancelada: ${service?.name ?? appointment.serviceId}, ${formatDateLabel(localDateKey(new Date(appointment.startAt), SALON_SCHEDULE.timezone))} a las ${formatTimeLabel(appointment.startAt)}. El hueco queda liberado.`;
}

function changeStep(
  flow: Extract<Flow, { mode: "change" }>,
  conversationId: string,
  text: string,
): string {
  switch (flow.step) {
    case "phone": {
      const parsed = phoneSchema.safeParse(text);
      if (!parsed.success) return "Escribe el teléfono con el que reservaste (p. ej. 600 123 456).";
      flow.phone = parsed.data;
      const candidates = upcomingByPhone(parsed.data);
      if (candidates.length === 0) {
        flows().delete(conversationId);
        return "No he encontrado citas futuras con ese teléfono (con más de 12 h de antelación).";
      }
      if (candidates.length === 1) {
        flow.appointmentId = candidates[0].id;
        flow.step = "date";
        flows().set(conversationId, flow);
        return "¿Para qué día la mueves? (p. ej. “mañana” o “15/12”)";
      }
      flow.candidates = candidates.map((a) => a.id);
      flow.step = "pick";
      flows().set(conversationId, flow);
      return `Tienes ${candidates.length} citas. ¿Cuál cambias?\n${numberedCitations(candidates)}\nResponde con el número.`;
    }
    case "pick": {
      const index = pickIndex(text, flow.candidates?.length ?? 0);
      if (index === undefined) return "Responde con el número de la cita que quieres cambiar.";
      flow.appointmentId = flow.candidates![index];
      flow.step = "date";
      flows().set(conversationId, flow);
      return "¿Para qué día la mueves? (p. ej. “mañana” o “15/12”)";
    }
    case "date": {
      const dateKey = parseDateKey(text);
      if (!dateKey) return "No he entendido la fecha. Escribe “mañana”, “15/12” o “2026-12-15”.";
      flow.dateKey = dateKey;
      flow.step = "time";
      flows().set(conversationId, flow);
      return `¿A qué hora el ${formatDateLabel(dateKey)}?`;
    }
    case "time": {
      const time = parseTime(text);
      if (!time) return 'No he entendido la hora. Escribe algo como "10:30".';
      const appointment = store.getAppointment(flow.appointmentId!);
      if (!appointment) {
        flows().delete(conversationId);
        return "Esa cita ya no existe.";
      }
      const startAt = startAtOf(flow.dateKey!, time);
      const result = store.updateAppointment({
        appointmentId: appointment.id,
        patch: { startAt },
      });
      if (!result.ok) {
        const slots = availabilityFor(flow.dateKey!, appointment.serviceId, appointment.addonIds);
        flows().delete(conversationId);
        return `No se ha podido cambiar la cita: ${result.failure.message}${slots.length ? `\n\nDisponibles el ${formatDateLabel(flow.dateKey!)}:\n${formatSlots(slots)}` : ""}`;
      }
      flows().delete(conversationId);
      return `🔁 Cita cambiada: ${bookingSummary(result.value.appointment)}`;
    }
  }
}

// ------------------------------------------------------------- intenciones

function detectIntent(lower: string): string | null {
  if (/^(hola|buenas|buenos dias|buenas tardes|buenas noches|hey|oye|que tal)\b/.test(lower)) {
    return "greeting";
  }
  if (lower.includes("cancel")) return "cancel";
  if (/\b(cambiar|cambio|modificar|modifica|mover|reprogramar)\b/.test(lower)) return "change";
  // "reserv*": sin \b final para casar también "reservar"/"reserva".
  if (/reserv|\bcita|\bturno|agendar|pedir hora/.test(lower)) return "reserve";
  if (/\b(servicios?|que ofrecen|catalogo|que hacen)\b/.test(lower)) return "services";
  if (/\b(horario|abren|cierran|a que hora|horas de apertura)\b/.test(lower)) return "hours";
  if (/\b(disponibilidad|huecos?|libres?|libre|agenda)\b/.test(lower)) return "availability";
  if (/\b(ayuda|help|que sabes hacer)\b/.test(lower)) return "help";
  return null;
}

/**
 * Extrae de un mensaje los datos ya dados de una reserva (servicio, día,
 * hora) para entrar en el paso que toque: los botones de la interfaz mandan
 * mensajes con los tres datos ya decididos.
 */
function prefillOne(text: string): {
  serviceId?: string;
  dateKey?: string;
  time?: string;
} {
  const withoutDates = text
    .replace(/\d{4}-\d{2}-\d{2}/g, " ")
    .replace(/\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b/g, " ")
    .replace(/\bpasado ma[ñn]?ana\b/gi, " ")
    .replace(/\bma[ñn]?ana\b/gi, " ");
  return {
    dateKey: parseDateKey(text),
    time: parseTime(withoutDates),
    serviceId: findService(text)?.id,
  };
}

/** Opciones rápidas del asistente demo (mismas que en el chat real). */
function demoQuickReplies(conversationId: string, reply: string): ChatQuickReply[] {
  const flow = flows().get(conversationId);
  if (flow) {
    switch (flow.mode) {
      case "reserve":
        if (flow.step === "service") return serviceQuickReplies();
        if (flow.step === "date") return dayQuickReplies();
        if (flow.step === "time") {
          return slotQuickReplies(availabilityFor(flow.dateKey!, flow.serviceId!), "time");
        }
        return [];
      case "availability":
        if (flow.step === "service") return serviceQuickReplies();
        if (flow.step === "date") return dayQuickReplies();
        return [];
      case "cancel":
      case "change": {
        if (flow.step !== "pick") return [];
        const candidates = (flow.candidates ?? [])
          .map((id) => store.getAppointment(id))
          .filter((a): a is Appointment => Boolean(a));
        return pickQuickReplies(candidates, "numbered");
      }
    }
  }

  if (reply.startsWith("Huecos el")) {
    const last = lastAvailability.get(conversationId);
    if (!last) return [];
    const service = SERVICES.find((s) => s.id === last.serviceId);
    return slotQuickReplies(last.slots, "booking", { service, dateKey: last.dateKey });
  }
  if (/^(✅|🔁|❌)/.test(reply)) return followUpQuickReplies();
  if (reply.startsWith("Catálogo Destellos Nails")) return serviceQuickReplies();
  if (
    reply.startsWith("¡Hola!") ||
    reply.startsWith("Puedo ayudarte") ||
    reply.startsWith("No estoy seguro") ||
    reply.startsWith("Horario:")
  ) {
    return STARTER_QUICK_REPLIES;
  }
  return [];
}

/**
 * Procesa el último mensaje del usuario y devuelve la respuesta del
 * asistente demo con sus opciones rápidas. Estado por conversationId en
 * memoria.
 */
export function runDemoChat(conversationId: string, messages: ChatMessage[]): DemoReply {
  const reply = demoReply(conversationId, messages);
  return { reply, quickReplies: demoQuickReplies(conversationId, reply) };
}

function demoReply(conversationId: string, messages: ChatMessage[]): string {
  const lastUser = [...messages].reverse().find((m) => m.role === "user");
  if (!lastUser) return GREETING;
  const text = lastUser.content;
  const lower = fold(text);

  const existing = flows().get(conversationId);
  if (existing) return handleStep(existing, conversationId, text);

  switch (detectIntent(lower)) {
    case "greeting":
      return GREETING;
    case "help":
      return HELP;
    case "services":
      return `Catálogo Destellos Nails:\n${serviceList()}\n\nLa manicura básica y la semipermanente son los más pedidos 😉`;
    case "hours":
      return "Horario:\n• Lunes a viernes: 10:00–19:00\n• Sábado: 10:00–14:00\n• Domingo: cerrado\n\nEntre citas dejamos 10 min de margen. Los cambios y cancelaciones se piden con al menos 12 horas de antelación.";
    case "reserve": {
      // Con botones, el mensaje puede traer ya servicio/día/hora: se entra en
      // el paso que toque y solo se pregunta lo que falta.
      const data = prefillOne(text);
      const flow: Extract<Flow, { mode: "reserve" }> = {
        mode: "reserve",
        step: "service",
        ...data,
      };
      if (data.serviceId && data.dateKey && data.time) flow.step = "name";
      else if (data.serviceId && data.dateKey) flow.step = "time";
      else if (data.serviceId) flow.step = "date";
      flows().set(conversationId, flow);
      const service = data.serviceId
        ? SERVICES.find((s) => s.id === data.serviceId)
        : undefined;
      switch (flow.step) {
        case "date":
          return `Perfecto: ${service?.name ?? ""} (${service?.durationMinutes ?? ""} min). ¿Para qué día? (p. ej. "mañana", "15/12" o "2026-12-15"; domingo cerrado)`;
        case "time":
          return `¿A qué hora el ${formatDateLabel(data.dateKey!)}? Elige una opción o escribe la hora (p. ej. "10:30").`;
        case "name":
          return "Perfecto. ¿Tu nombre?";
        default:
          return `¡Vamos a reservar! 🌸\n\n${SERVICE_QUESTION}`;
      }
    }
    case "availability": {
      flows().set(conversationId, { mode: "availability", step: "service" });
      return `Te enseño los huecos libres.\n\n${SERVICE_QUESTION}`;
    }
    case "cancel": {
      flows().set(conversationId, { mode: "cancel", step: "phone" });
      return "Claro, para cancelar dime el teléfono con el que reservaste.";
    }
    case "change": {
      flows().set(conversationId, { mode: "change", step: "phone" });
      return "Para cambiar la cita dime primero el teléfono con el que reservaste.";
    }
    default:
      return `No estoy seguro de entender eso.\n\n${HELP}`;
  }
}

/** Solo para pruebas: limpia los flujos de conversación. */
export function resetDemoChatFlows(): void {
  flows().clear();
  historyStore().clear();
  lastAvailability.clear();
}
