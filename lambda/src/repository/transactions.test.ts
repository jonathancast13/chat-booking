import { describe, expect, it } from "vitest";
import type { Appointment } from "@/shared/types";
import {
  buildCancelTransaction,
  buildCreateTransaction,
  buildUpdateTransaction,
} from "./transactions";

const TABLE = "test-table";

function makeAppointment(overrides: Partial<Appointment> = {}): Appointment {
  return {
    id: "appt-1",
    startAt: "2026-12-14T10:00:00+01:00",
    durationMinutes: 45,
    serviceId: "manicura-basica",
    addonIds: [],
    customerName: "Ana Ejemplo",
    customerPhone: "+34600123456",
    status: "confirmed",
    attendance: "pending",
    source: "chat",
    createdAt: "2026-12-12T10:00:00.000Z",
    updatedAt: "2026-12-12T10:00:00.000Z",
    ...overrides,
  };
}

describe("buildCreateTransaction", () => {
  it("crea cita + 6 slots (45 min + 10 de margen) + ítem de idempotencia", () => {
    const built = buildCreateTransaction(TABLE, makeAppointment(), "clave-idempotente-01");
    const items = built.input.TransactItems ?? [];

    // Layout: [0] cita, [1..6] slots, [7] idempotencia
    expect(items).toHaveLength(8);
    expect(built.headIndex).toBe(0);
    expect(built.slotPutIndexes).toEqual([1, 2, 3, 4, 5, 6]);
    expect(built.idempotencyIndex).toBe(7);

    // La cita no lleva condición (la protege el ítem de idempotencia).
    expect(items[0].Put?.ConditionExpression).toBeUndefined();

    // Cada slot se reclama solo si nadie lo tiene (anti-duplicados).
    for (const i of built.slotPutIndexes) {
      expect(items[i].Put?.ConditionExpression).toBe("attribute_not_exists(PK)");
      expect(items[i].Put?.Item?.PK).toBe("SLOT#2026-12-14");
      expect(items[i].Put?.Item?.appointmentId).toBe("appt-1");
      // Sin datos personales en los slots.
      expect(items[i].Put?.Item?.customerName).toBeUndefined();
    }
    expect(items[6].Put?.Item?.SK).toBe("10:50");

    // Idempotencia: condición + token para reintentos tras timeout.
    expect(items[7].Put?.ConditionExpression).toBe("attribute_not_exists(PK)");
    expect(built.input.ClientRequestToken).toMatch(/^[0-9a-f]{36}$/);
    expect(built.input.ClientRequestToken).toBe(
      buildCreateTransaction(TABLE, makeAppointment(), "clave-idempotente-01").input
        .ClientRequestToken,
    );
    expect(built.input.ClientRequestToken!.length).toBeLessThanOrEqual(36);
  });
});

describe("buildUpdateTransaction", () => {
  it("mueve la cita: libera los slots antiguos y reclama los nuevos", () => {
    const previous = makeAppointment();
    const next = makeAppointment({
      startAt: "2026-12-14T11:00:00+01:00",
      updatedAt: "2026-12-12T11:00:00.000Z",
    });

    const built = buildUpdateTransaction(TABLE, previous, next);
    const items = built.input.TransactItems ?? [];

    // [0] actualización + 6 deletes + 6 puts
    expect(items).toHaveLength(13);
    expect(built.slotDeleteIndexes).toHaveLength(6);
    expect(built.slotPutIndexes).toHaveLength(6);

    // Bloqueo optimista: exige el updatedAt cargado.
    expect(items[0].Update?.ConditionExpression).toBe(
      "attribute_exists(PK) AND updatedAt = :prevUpdatedAt",
    );
    expect(items[0].Update?.ExpressionAttributeValues?.[":prevUpdatedAt"]).toBe(
      previous.updatedAt,
    );

    // Los deletes solo tocan slots propios de la cita.
    expect(items[1].Delete?.ConditionExpression).toContain("appointmentId = :appointmentId");
    // Los nuevos slots exigen estar libres.
    expect(items[7].Put?.ConditionExpression).toBe("attribute_not_exists(PK)");
    expect(items[7].Put?.Item?.SK).toBe("11:00");
  });

  it("con solapamiento parcial solo reajusta los slots que cambian", () => {
    const previous = makeAppointment({ durationMinutes: 120 }); // 10:00 → ocupa hasta 12:10
    const next = makeAppointment({
      durationMinutes: 120,
      startAt: "2026-12-14T10:30:00+01:00",
      updatedAt: "2026-12-12T11:00:00.000Z",
    });

    const built = buildUpdateTransaction(TABLE, previous, next);
    // Comunes (10:30–12:00) no se tocan: ni delete ni put.
    expect(built.slotDeleteIndexes).toHaveLength(3); // 10:00, 10:10, 10:20
    expect(built.slotPutIndexes).toHaveLength(3); // 12:10, 12:20, 12:30
  });
});

describe("buildCancelTransaction", () => {
  it("cambia el estado y libera todos los slots en la misma transacción", () => {
    const appointment = makeAppointment();
    const built = buildCancelTransaction(
      TABLE,
      appointment,
      "2026-12-12T12:00:00.000Z",
    );
    const items = built.input.TransactItems ?? [];

    expect(items).toHaveLength(7); // 1 update + 6 deletes
    expect(items[0].Update?.ConditionExpression).toBe(
      "attribute_exists(PK) AND #status = :confirmed",
    );
    expect(items[0].Update?.ExpressionAttributeValues?.[":cancelled"]).toBe("cancelled");
    for (const i of built.slotDeleteIndexes) {
      expect(items[i].Delete?.ConditionExpression).toContain("appointmentId");
    }
  });
});
