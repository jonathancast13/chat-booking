import { describe, expect, it } from "vitest";
import type { Appointment } from "@/shared/types";
import {
  chatPk,
  fromItem,
  hashIdempotencyKey,
  clientRequestToken,
  idempotencyPk,
  slotKeyParts,
  startGsiSk,
  toItem,
  trimChatHistory,
  chatHistoryTtl,
} from "./items";

const appointment: Appointment = {
  id: "abc-123",
  startAt: "2026-12-14T10:00:00+01:00",
  durationMinutes: 45,
  serviceId: "manicura-basica",
  addonIds: ["nail-art-sencillo"],
  customerName: "Ana Ejemplo",
  customerPhone: "+34600123456",
  status: "confirmed",
  attendance: "pending",
  source: "chat",
  createdAt: "2026-12-12T10:00:00.000Z",
  updatedAt: "2026-12-12T10:00:00.000Z",
};

describe("items", () => {
  it("mapea la cita a su ítem con índices de día e inicio", () => {
    const item = toItem(appointment);
    expect(item.PK).toBe("APPT#abc-123");
    expect(item.SK).toBe("META");
    expect(item.GSI1PK).toBe("DAY#2026-12-14");
    expect(item.GSI1SK).toBe(startGsiSk(appointment.startAt));
    expect(item.customerName).toBe("Ana Ejemplo");
  });

  it("roundtrip ítem ↔ cita sin pérdida de campos", () => {
    expect(fromItem(toItem(appointment))).toEqual(appointment);
  });

  it("GSI1SK ordena lexicográficamente por inicio", () => {
    const early = startGsiSk("2026-12-14T10:00:00+01:00");
    const late = startGsiSk("2026-12-14T11:00:00+01:00");
    expect(early < late).toBe(true);
    expect(early).toHaveLength("START#".length + 12);
  });

  it("divide las claves de slot en PK/SK por día", () => {
    expect(slotKeyParts("SLOT#2026-12-14#10:50")).toEqual({
      pk: "SLOT#2026-12-14",
      sk: "10:50",
    });
    expect(() => slotKeyParts("MALA#clave")).toThrow();
  });

  it("la clave de idempotencia es un hash estable de 64 hex", () => {
    const a = hashIdempotencyKey("clave-de-idempotencia-123");
    const b = hashIdempotencyKey("clave-de-idempotencia-123");
    const c = hashIdempotencyKey("otra-clave-distinta-456");
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(idempotencyPk(a)).toBe(`IDEMP#${a}`);
  });

  it("clientRequestToken es estable y cabe en el límite de DynamoDB (36)", () => {
    const a = clientRequestToken("clave-de-idempotencia-123");
    const b = clientRequestToken("clave-de-idempotencia-123");
    const c = clientRequestToken("otra-clave-distinta-456");
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toMatch(/^[0-9a-f]{36}$/);
    expect(a).toBe(hashIdempotencyKey("clave-de-idempotencia-123").slice(0, 36));
  });
});

describe("historial de chat (CHT# con TTL)", () => {
  it("la clave del historial usa el prefijo CHAT#", () => {
    expect(chatPk("conv-12345678")).toBe("CHAT#conv-12345678");
  });

  it("recorta el historial a los 30 mensajes más recientes", () => {
    const messages = Array.from({ length: 45 }, (_, i) => ({
      role: i % 2 === 0 ? ("user" as const) : ("assistant" as const),
      content: `mensaje ${i}`,
    }));
    const trimmed = trimChatHistory(messages);
    expect(trimmed).toHaveLength(30);
    expect(trimmed[0].content).toBe("mensaje 15");
    expect(trimmed[29].content).toBe("mensaje 44");
  });

  it("no recorta historiales cortos", () => {
    const messages = [{ role: "user" as const, content: "hola" }];
    expect(trimChatHistory(messages)).toEqual(messages);
  });

  it("el TTL es ahora + 30 días en segundos", () => {
    const nowMs = Date.parse("2026-12-13T00:00:00.000Z");
    const ttl = chatHistoryTtl(nowMs);
    expect(ttl).toBe(Math.floor(nowMs / 1000) + 30 * 24 * 3600);
    expect(ttl).toBeGreaterThan(Math.floor(nowMs / 1000));
  });
});
