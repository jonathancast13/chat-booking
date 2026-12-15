import type { TransactWriteCommandInput } from "@aws-sdk/lib-dynamodb";
import { occupancySlotKeys } from "@/domain/schedule";
import type { Appointment } from "@/shared/types";
import {
  appointmentPk,
  clientRequestToken,
  hashIdempotencyKey,
  idempotencyPk,
  META_SK,
  slotKeyParts,
  toItem,
} from "./items";

/**
 * Constructores PUROS de transacciones de DynamoDB (TransactWriteItems).
 *
 * Toda escritura de agenda pasa por aquí: la cita y la reclamación de sus
 * slots se aplican de forma atómica. Si otro cliente ya ocupó un slot, la
 * transacción entera falla (ConditionalCheckFailed) y no se guarda nada:
 * dos clientes no pueden reservar el mismo intervalo.
 *
 * Se mantienen puros para poder testearlos sin DynamoDB.
 */

export interface BuiltTransaction {
  input: TransactWriteCommandInput;
  headIndex: number;
  slotPutIndexes: number[];
  slotDeleteIndexes: number[];
  idempotencyIndex?: number;
}

function slotPut(
  tableName: string,
  fullKey: string,
  appointment: Appointment,
): NonNullable<TransactWriteCommandInput["TransactItems"]>[number] {
  const { pk, sk } = slotKeyParts(fullKey);
  return {
    Put: {
      TableName: tableName,
      Item: {
        PK: pk,
        SK: sk,
        appointmentId: appointment.id,
        startAt: appointment.startAt,
        // Sin datos personales en los slots.
      },
      ConditionExpression: "attribute_not_exists(PK)",
    },
  };
}

function slotDelete(
  tableName: string,
  fullKey: string,
  appointmentId: string,
): NonNullable<TransactWriteCommandInput["TransactItems"]>[number] {
  const { pk, sk } = slotKeyParts(fullKey);
  return {
    Delete: {
      TableName: tableName,
      Key: { PK: pk, SK: sk },
      ConditionExpression: "attribute_exists(PK) AND appointmentId = :appointmentId",
      ExpressionAttributeValues: { ":appointmentId": appointmentId },
    },
  };
}

/**
 * Crear cita: idempotente (clave de idempotencia + ClientRequestToken).
 * Layout: [0] cita, [1..n] slots, [último] idempotencia.
 */
export function buildCreateTransaction(
  tableName: string,
  appointment: Appointment,
  idempotencyKey: string,
): BuiltTransaction {
  const hash = hashIdempotencyKey(idempotencyKey);
  const slotKeys = occupancySlotKeys(appointment.startAt, appointment.durationMinutes);

  const slotItems = slotKeys.map((k) => slotPut(tableName, k, appointment));
  const idempotencyItem = {
    Put: {
      TableName: tableName,
      Item: {
        PK: idempotencyPk(hash),
        SK: META_SK,
        appointmentId: appointment.id,
        createdAt: appointment.createdAt,
      },
      ConditionExpression: "attribute_not_exists(PK)",
    },
  };

  return {
    input: {
      // El token debe ser único por intento: si se reutiliza con un cuerpo
      // distinto (reintento con id/updatedAt nuevos), DynamoDB lanza
      // IdempotentParameterMismatchException y no llega el replay por clave.
      ClientRequestToken: clientRequestToken(
        `${idempotencyKey}:${appointment.id}:${appointment.updatedAt}`,
      ),
      TransactItems: [
        { Put: { TableName: tableName, Item: toItem(appointment) } },
        ...slotItems,
        idempotencyItem,
      ],
    },
    headIndex: 0,
    slotPutIndexes: slotKeys.map((_, i) => i + 1),
    slotDeleteIndexes: [],
    idempotencyIndex: 1 + slotKeys.length,
  };
}

/**
 * Modificar cita: revalida y reclama los slots nuevos y libera los antiguos
 * en la MISMA transacción, con bloqueo optimista sobre `updatedAt`.
 * Layout: [0] actualización de cita, luego deletes y puts de slots.
 */
export function buildUpdateTransaction(
  tableName: string,
  previous: Appointment,
  next: Appointment,
): BuiltTransaction {
  const prevKeys = occupancySlotKeys(previous.startAt, previous.durationMinutes);
  const nextKeySet = new Set(occupancySlotKeys(next.startAt, next.durationMinutes));
  const prevKeySet = new Set(prevKeys);

  const toDelete = prevKeys.filter((k) => !nextKeySet.has(k));
  const toPut = [...nextKeySet].filter((k) => !prevKeySet.has(k));

  const head: NonNullable<TransactWriteCommandInput["TransactItems"]>[number] = {
    Update: {
      TableName: tableName,
      Key: { PK: appointmentPk(next.id), SK: META_SK },
      UpdateExpression:
        "SET startAt = :startAt, durationMinutes = :durationMinutes, serviceId = :serviceId, " +
        "addonIds = :addonIds, customerName = :customerName, customerPhone = :customerPhone, " +
        "GSI1PK = :gsi1pk, GSI1SK = :gsi1sk, updatedAt = :updatedAt, attendance = :attendance",
      ConditionExpression: "attribute_exists(PK) AND updatedAt = :prevUpdatedAt",
      ExpressionAttributeValues: {
        ":prevUpdatedAt": previous.updatedAt,
        ":startAt": next.startAt,
        ":durationMinutes": next.durationMinutes,
        ":serviceId": next.serviceId,
        ":addonIds": next.addonIds,
        ":customerName": next.customerName,
        ":customerPhone": next.customerPhone,
        ":gsi1pk": toItem(next).GSI1PK,
        ":gsi1sk": toItem(next).GSI1SK,
        ":updatedAt": next.updatedAt,
        ":attendance": next.attendance,
      },
    },
  };

  const deleteItems = toDelete.map((k) => slotDelete(tableName, k, previous.id));
  const putItems = toPut.map((k) => slotPut(tableName, k, next));

  const slotDeleteIndexes = deleteItems.map((_, i) => 1 + i);
  const slotPutIndexes = putItems.map((_, i) => 1 + deleteItems.length + i);

  return {
    input: {
      ClientRequestToken: clientRequestToken(`update:${next.id}:${next.updatedAt}`),
      TransactItems: [head, ...deleteItems, ...putItems],
    },
    headIndex: 0,
    slotPutIndexes,
    slotDeleteIndexes,
  };
}

/**
 * Cancelar cita: cambia el estado y libera todos sus slots atómicamente.
 * Layout: [0] actualización de estado, [1..n] deletes de slots.
 */
export function buildCancelTransaction(
  tableName: string,
  appointment: Appointment,
  updatedAt: string,
): BuiltTransaction {
  const slotKeys = occupancySlotKeys(appointment.startAt, appointment.durationMinutes);

  const head: NonNullable<TransactWriteCommandInput["TransactItems"]>[number] = {
    Update: {
      TableName: tableName,
      Key: { PK: appointmentPk(appointment.id), SK: META_SK },
      UpdateExpression: "SET #status = :cancelled, updatedAt = :updatedAt",
      ConditionExpression: "attribute_exists(PK) AND #status = :confirmed",
      ExpressionAttributeNames: { "#status": "status" },
      ExpressionAttributeValues: {
        ":cancelled": "cancelled",
        ":confirmed": "confirmed",
        ":updatedAt": updatedAt,
      },
    },
  };

  const deleteItems = slotKeys.map((k) => slotDelete(tableName, k, appointment.id));

  return {
    input: {
      ClientRequestToken: clientRequestToken(
        `cancel:${appointment.id}:${appointment.updatedAt}`,
      ),
      TransactItems: [head, ...deleteItems],
    },
    headIndex: 0,
    slotPutIndexes: [],
    slotDeleteIndexes: deleteItems.map((_, i) => i + 1),
  };
}
