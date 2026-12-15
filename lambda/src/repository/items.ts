import { createHash } from "node:crypto";
import { localDateKey } from "@/domain/timezone";
import type { Appointment } from "@/shared/types";

/**
 * Formato de ítems de la tabla única (ver docs/decisions.md):
 *
 * - Cita:        PK=APPT#<id>        SK=META
 *                GSI1PK=DAY#<fecha>  GSI1SK=START#<segundos epoch con relleno>
 * - Slot:        PK=SLOT#<fecha>     SK=<HH:MM>   (reclamo atómico del hueco)
 * - Idempotencia: PK=IDEMP#<hash>    SK=META
 */

export const META_SK = "META";

export const appointmentPk = (id: string): string => `APPT#${id}`;
export const dayGsiPk = (dateKey: string): string => `DAY#${dateKey}`;
export const slotPk = (dateKey: string): string => `SLOT#${dateKey}`;
export const idempotencyPk = (hash: string): string => `IDEMP#${hash}`;
/** Historial de conversación: PK=CHAT#<conversationId> SK=META (con TTL). */
export const chatPk = (conversationId: string): string => `CHAT#${conversationId}`;

/** Máximo de mensajes guardados por conversación (los más recientes). */
export const CHAT_HISTORY_LIMIT = 30;
/** Retención del historial en DynamoDB (días); el atributo ttl lo gestiona la tabla. */
export const CHAT_HISTORY_TTL_DAYS = 30;

/** Recorta el historial a los últimos `limit` mensajes. */
export function trimChatHistory<T>(messages: T[], limit = CHAT_HISTORY_LIMIT): T[] {
  return messages.length > limit ? messages.slice(messages.length - limit) : messages;
}

/** TTL del ítem de historial: instante actual + 30 días, en segundos epoch. */
export function chatHistoryTtl(nowMs: number = Date.now()): number {
  return Math.floor(nowMs / 1000) + CHAT_HISTORY_TTL_DAYS * 24 * 3600;
}

/** Orden lexicográfico por inicio de cita (segundos epoch con relleno). */
export function startGsiSk(startAtIso: string): string {
  const seconds = Math.floor(Date.parse(startAtIso) / 1000);
  return `START#${String(seconds).padStart(12, "0")}`;
}

/** Clave de idempotencia: hash estable (hex) para el ítem IDEMP# (PK). */
export function hashIdempotencyKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

/**
 * Token idempotente para `ClientRequestToken` de TransactWriteItems.
 * DynamoDB exige máx. 36 caracteres y el hash sha256 completo tiene 64,
 * así que se trunca (sigue siendo estable y con colisiones improbables).
 */
export function clientRequestToken(key: string): string {
  return hashIdempotencyKey(key).slice(0, 36);
}

export interface AppointmentItem {
  PK: string;
  SK: string;
  GSI1PK: string;
  GSI1SK: string;
  id: string;
  startAt: string;
  durationMinutes: number;
  serviceId: string;
  addonIds: string[];
  customerName: string;
  customerPhone: string;
  status: string;
  attendance: string;
  source: string;
  createdAt: string;
  updatedAt: string;
}

export function toItem(a: Appointment): AppointmentItem {
  return {
    PK: appointmentPk(a.id),
    SK: META_SK,
    GSI1PK: dayGsiPk(localDateOfIso(a.startAt)),
    GSI1SK: startGsiSk(a.startAt),
    id: a.id,
    startAt: a.startAt,
    durationMinutes: a.durationMinutes,
    serviceId: a.serviceId,
    addonIds: a.addonIds,
    customerName: a.customerName,
    customerPhone: a.customerPhone,
    status: a.status,
    attendance: a.attendance,
    source: a.source,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
  };
}

export function fromItem(item: AppointmentItem): Appointment {
  return {
    id: item.id,
    startAt: item.startAt,
    durationMinutes: item.durationMinutes,
    serviceId: item.serviceId,
    addonIds: item.addonIds ?? [],
    customerName: item.customerName,
    customerPhone: item.customerPhone,
    status: item.status as Appointment["status"],
    attendance: item.attendance as Appointment["attendance"],
    source: item.source as Appointment["source"],
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

/** Fecha local (YYYY-MM-DD) de un inicio en ISO con offset. */
export function localDateOfIso(startAtIso: string): string {
  return localDateKey(new Date(startAtIso), process.env.SALON_TIMEZONE ?? "Europe/Madrid");
}

/**
 * Divide una clave de slot "SLOT#<fecha>#<HH:MM>" en PK/SK de DynamoDB.
 * La partición es el día: una Query por día devuelve todos los slots reclamados.
 */
export function slotKeyParts(fullKey: string): { pk: string; sk: string } {
  const match = /^SLOT#([\d-]{10})#(\d{2}:\d{2})$/.exec(fullKey);
  if (!match) throw new Error(`Clave de slot inválida: ${fullKey}`);
  return { pk: slotPk(match[1]), sk: match[2] };
}
