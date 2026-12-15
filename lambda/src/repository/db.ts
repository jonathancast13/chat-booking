import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import type { Appointment, AttendanceStatus, ChatMessage } from "@/shared/types";
import { logError } from "../logger";
import {
  appointmentPk,
  chatHistoryTtl,
  chatPk,
  fromItem,
  hashIdempotencyKey,
  idempotencyPk,
  META_SK,
  slotPk,
  trimChatHistory,
  type AppointmentItem,
} from "./items";
import {
  buildCancelTransaction,
  buildCreateTransaction,
  buildUpdateTransaction,
} from "./transactions";

/**
 * Ejecutores finos sobre DynamoDB. Toda la lógica de concurrencia vive en
 * `transactions.ts` (puro y testeado); aquí solo se ejecuta y se traducen
 * los fallos a códigos de dominio. Nunca se registran datos personales.
 */

const docClient = DynamoDBDocumentClient.from(
  new DynamoDBClient({}),
  { marshallOptions: { removeUndefinedValues: true } },
);

function table(): string {
  const name = process.env.APPOINTMENTS_TABLE;
  if (!name) throw new Error("APPOINTMENTS_TABLE no definida");
  return name;
}

export type RepoFailure =
  | "slot_unavailable"
  | "conflict"
  | "not_found"
  | "storage_error";

export type RepoResult<T> =
  | { ok: true; value: T }
  | { ok: false; failure: RepoFailure };

interface CancellationReason {
  Code?: string;
}

function cancellationReasons(error: unknown): CancellationReason[] | null {
  const err = error as { name?: string; CancellationReasons?: CancellationReason[] };
  if (err?.name !== "TransactionCanceledException") return null;
  return err.CancellationReasons ?? [];
}

function isConditionalCheckFailed(reasons: CancellationReason[] | null, index: number): boolean {
  return reasons?.[index]?.Code === "ConditionalCheckFailed";
}

function logStorageError(operation: string, error: unknown): void {
  // Solo metadatos del error: nunca nombres ni teléfonos.
  logError("error_de_almacenamiento", {
    operation,
    errorName: (error as { name?: string })?.name ?? "unknown",
    errorCode: (error as { $metadata?: { httpStatusCode?: number } })?.$metadata
      ?.httpStatusCode,
  });
}

// ------------------------------------------------------------------ lecturas

export async function getAppointment(id: string): Promise<Appointment | null> {
  const result = await docClient.send(
    new GetCommand({
      TableName: table(),
      Key: { PK: appointmentPk(id), SK: META_SK },
    }),
  );
  return result.Item ? fromItem(result.Item as AppointmentItem) : null;
}

/** Recupera la cita creada a partir de su clave de idempotencia. */
export async function findAppointmentByIdempotencyKey(
  idempotencyKey: string,
): Promise<Appointment | null> {
  const hash = hashIdempotencyKey(idempotencyKey);
  const idem = await docClient.send(
    new GetCommand({
      TableName: table(),
      Key: { PK: idempotencyPk(hash), SK: META_SK },
      ProjectionExpression: "appointmentId",
    }),
  );
  const appointmentId = idem.Item?.appointmentId as string | undefined;
  if (!appointmentId) return null;
  return getAppointment(appointmentId);
}

/** Slots reclamados de una fecha local (para calcular disponibilidad). */
export async function queryClaimedSlotTimes(dateKey: string): Promise<Set<string>> {
  const times = new Set<string>();
  let exclusiveStartKey: Record<string, unknown> | undefined;
  do {
    const page = await docClient.send(
      new QueryCommand({
        TableName: table(),
        KeyConditionExpression: "PK = :pk",
        ExpressionAttributeValues: { ":pk": slotPk(dateKey) },
        ProjectionExpression: "SK",
        ExclusiveStartKey: exclusiveStartKey,
      }),
    );
    for (const item of page.Items ?? []) {
      if (typeof item.SK === "string") times.add(item.SK);
    }
    exclusiveStartKey = page.LastEvaluatedKey;
  } while (exclusiveStartKey);
  return times;
}

/** Citas de un rango de fechas locales (máx. 31 días), ordenadas por inicio. */
export async function listAppointments(
  fromDateKey: string,
  toDateKey: string,
): Promise<Appointment[]> {
  const from = Date.parse(`${fromDateKey}T00:00:00Z`);
  const to = Date.parse(`${toDateKey}T00:00:00Z`);
  if (Number.isNaN(from) || Number.isNaN(to) || to < from) return [];

  const maxRangeMs = 31 * 24 * 3600 * 1000;
  const end = Math.min(to, from + maxRangeMs);

  const appointments: Appointment[] = [];
  for (let day = from; day <= end; day += 24 * 3600 * 1000) {
    const dateKey = new Date(day).toISOString().slice(0, 10);
    let exclusiveStartKey: Record<string, unknown> | undefined;
    do {
      const page = await docClient.send(
        new QueryCommand({
          TableName: table(),
          IndexName: "GSI1",
          KeyConditionExpression: "GSI1PK = :day",
          ExpressionAttributeValues: { ":day": `DAY#${dateKey}` },
          ScanIndexForward: true,
          ExclusiveStartKey: exclusiveStartKey,
        }),
      );
      for (const item of page.Items ?? []) {
        appointments.push(fromItem(item as AppointmentItem));
      }
      exclusiveStartKey = page.LastEvaluatedKey;
    } while (exclusiveStartKey);
  }
  return appointments;
}

// ------------------------------------------------------------------ escrituras

export interface CreateOutcome {
  appointment: Appointment;
  /** true si la petición era un reintento y la cita ya existía. */
  replay: boolean;
}

export async function createAppointment(
  appointment: Appointment,
  idempotencyKey: string,
): Promise<RepoResult<CreateOutcome>> {
  // Reintento conocido: si la clave ya se guardó, devolvemos esa cita sin
  // reintentar la transacción (igual que el demo store).
  const known = await findAppointmentByIdempotencyKey(idempotencyKey);
  if (known) {
    return { ok: true, value: { appointment: known, replay: true } };
  }

  const built = buildCreateTransaction(table(), appointment, idempotencyKey);
  try {
    await docClient.send(new TransactWriteCommand(built.input));
    return { ok: true, value: { appointment, replay: false } };
  } catch (error) {
    const reasons = cancellationReasons(error);

    // Dos peticiones simultáneas con la misma clave: el token de una de ellas
    // se rechaza por diferencia de cuerpo. Se resuelve como replay.
    if ((error as { name?: string })?.name === "IdempotentParameterMismatchException") {
      const existing = await findAppointmentByIdempotencyKey(idempotencyKey);
      if (existing) {
        return { ok: true, value: { appointment: existing, replay: true } };
      }
    }

    if (isConditionalCheckFailed(reasons, built.idempotencyIndex ?? -1)) {
      // Reintento de una operación idéntica: devolvemos la cita existente.
      const existing = await findAppointmentByIdempotencyKey(idempotencyKey);
      if (existing) {
        return { ok: true, value: { appointment: existing, replay: true } };
      }
    }

    if (built.slotPutIndexes.some((i) => isConditionalCheckFailed(reasons, i))) {
      return { ok: false, failure: "slot_unavailable" };
    }

    logStorageError("create_appointment", error);
    return { ok: false, failure: "storage_error" };
  }
}

export async function updateAppointment(
  previous: Appointment,
  next: Appointment,
): Promise<RepoResult<Appointment>> {
  const built = buildUpdateTransaction(table(), previous, next);
  try {
    await docClient.send(new TransactWriteCommand(built.input));
    return { ok: true, value: next };
  } catch (error) {
    const reasons = cancellationReasons(error);

    if (built.slotPutIndexes.some((i) => isConditionalCheckFailed(reasons, i))) {
      return { ok: false, failure: "slot_unavailable" };
    }

    if (isConditionalCheckFailed(reasons, built.headIndex)) {
      const current = await getAppointment(previous.id);
      if (!current) return { ok: false, failure: "not_found" };
      // Bloqueo optimista: otra modificación se adelantó.
      return { ok: false, failure: "conflict" };
    }

    logStorageError("update_appointment", error);
    return { ok: false, failure: "storage_error" };
  }
}

export interface CancelOutcome {
  status: "cancelled";
  /** true si la cita ya estaba cancelada (reintento). */
  alreadyCancelled: boolean;
}

export async function cancelAppointment(
  appointment: Appointment,
): Promise<RepoResult<CancelOutcome>> {
  if (appointment.status === "cancelled") {
    return { ok: true, value: { status: "cancelled", alreadyCancelled: true } };
  }
  const built = buildCancelTransaction(
    table(),
    appointment,
    new Date().toISOString(),
  );
  try {
    await docClient.send(new TransactWriteCommand(built.input));
    return { ok: true, value: { status: "cancelled", alreadyCancelled: false } };
  } catch (error) {
    const reasons = cancellationReasons(error);
    if (isConditionalCheckFailed(reasons, built.headIndex)) {
      const current = await getAppointment(appointment.id);
      if (!current) return { ok: false, failure: "not_found" };
      if (current.status === "cancelled") {
        return { ok: true, value: { status: "cancelled", alreadyCancelled: true } };
      }
      return { ok: false, failure: "conflict" };
    }
    logStorageError("cancel_appointment", error);
    return { ok: false, failure: "storage_error" };
  }
}

export async function setAttendance(
  appointmentId: string,
  attendance: AttendanceStatus,
): Promise<RepoResult<Appointment>> {
  try {
    const result = await docClient.send(
      new UpdateCommand({
        TableName: table(),
        Key: { PK: appointmentPk(appointmentId), SK: META_SK },
        UpdateExpression: "SET attendance = :attendance, updatedAt = :updatedAt",
        ConditionExpression: "attribute_exists(PK)",
        ExpressionAttributeValues: {
          ":attendance": attendance,
          ":updatedAt": new Date().toISOString(),
        },
        ReturnValues: "ALL_NEW",
      }),
    );
    return { ok: true, value: fromItem(result.Attributes as AppointmentItem) };
  } catch (error) {
    const err = error as { name?: string };
    if (err?.name === "ConditionalCheckFailedException") {
      return { ok: false, failure: "not_found" };
    }
    logStorageError("set_attendance", error);
    return { ok: false, failure: "storage_error" };
  }
}

// ---------------------------------------------------------- historial de chat

/**
 * Historial de la conversación (ítem CHAT#<id> con TTL de 30 días).
 * Ambas funciones LANZAN ante un fallo de almacenamiento: el llamador
 * responde 503 sin presentar nada como confirmado.
 */

/** Últimos N mensajes de la conversación; [] si aún no existe. */
export async function loadChatHistory(conversationId: string): Promise<ChatMessage[]> {
  try {
    const result = await docClient.send(
      new GetCommand({
        TableName: table(),
        Key: { PK: chatPk(conversationId), SK: META_SK },
        ProjectionExpression: "messages",
      }),
    );
    const messages = result.Item?.messages;
    return Array.isArray(messages) ? (messages as ChatMessage[]) : [];
  } catch (error) {
    logStorageError("load_chat_history", error);
    throw error;
  }
}

// ------------------------------------------------- estado del asistente (fallback)

/** Ítem `CHAT#<id>` + `FLOW`: estado del asistente por reglas (JSON opaco). */
const FLOW_SK = "FLOW";

/**
 * Estado del flujo del asistente por reglas. `null` si no hay flujo activo.
 * LANZA ante un fallo de almacenamiento (el llamador responde 503).
 */
export async function loadChatFlow(conversationId: string): Promise<unknown | null> {
  try {
    const result = await docClient.send(
      new GetCommand({
        TableName: table(),
        Key: { PK: chatPk(conversationId), SK: FLOW_SK },
        ProjectionExpression: "flow",
      }),
    );
    return result.Item?.flow ?? null;
  } catch (error) {
    logStorageError("load_chat_flow", error);
    throw error;
  }
}

/**
 * Guarda el estado del flujo del asistente por reglas, o lo borra con `null`.
 * El estado es solo datos de la reserva (servicio, día, hora…): nunca se
 * registran nombres ni teléfonos en logs. LANZA ante un fallo.
 */
export async function saveChatFlow(conversationId: string, flow: unknown | null): Promise<void> {
  try {
    if (flow === null) {
      await docClient.send(
        new DeleteCommand({
          TableName: table(),
          Key: { PK: chatPk(conversationId), SK: FLOW_SK },
        }),
      );
      return;
    }
    await docClient.send(
      new PutCommand({
        TableName: table(),
        Item: {
          PK: chatPk(conversationId),
          SK: FLOW_SK,
          flow,
          ttl: chatHistoryTtl(),
        },
      }),
    );
  } catch (error) {
    logStorageError("save_chat_flow", error);
    throw error;
  }
}

/** Guarda el historial recortado (más recientes) con TTL de 30 días. */
export async function saveChatHistory(
  conversationId: string,
  messages: ChatMessage[],
): Promise<void> {
  try {
    await docClient.send(
      new PutCommand({
        TableName: table(),
        Item: {
          PK: chatPk(conversationId),
          SK: META_SK,
          messages: trimChatHistory(messages),
          ttl: chatHistoryTtl(),
          updatedAt: new Date().toISOString(),
        },
      }),
    );
  } catch (error) {
    logStorageError("save_chat_history", error);
    throw error;
  }
}
