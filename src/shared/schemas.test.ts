import { describe, expect, it } from "vitest";
import {
  chatRequestSchema,
  createAppointmentSchema,
  updateAppointmentSchema,
} from "./schemas";

describe("createAppointmentSchema", () => {
  const valid = {
    customerName: "Ana Ejemplo",
    customerPhone: "+34 600 123 456",
    serviceId: "manicura-basica",
    startAt: "2026-12-15T10:00:00+01:00",
    idempotencyKey: "11111111-2222-3333-4444-555555555555",
  };

  it("acepta una reserva válida y aplica defaults", () => {
    const parsed = createAppointmentSchema.parse(valid);
    expect(parsed.source).toBe("manual");
    expect(parsed.addonIds).toEqual([]);
  });

  it("rechaza teléfonos inválidos", () => {
    expect(
      createAppointmentSchema.safeParse({ ...valid, customerPhone: "abc" }).success,
    ).toBe(false);
  });

  it("rechaza inicios sin offset horario", () => {
    expect(
      createAppointmentSchema.safeParse({ ...valid, startAt: "2026-12-15T10:00:00" })
        .success,
    ).toBe(false);
  });

  it("rechaza nombres demasiado cortos y sin idempotencyKey", () => {
    expect(createAppointmentSchema.safeParse({ ...valid, customerName: "A" }).success).toBe(
      false,
    );
    const { idempotencyKey: _k, ...withoutKey } = valid;
    void _k;
    expect(createAppointmentSchema.safeParse(withoutKey).success).toBe(false);
  });
});

describe("updateAppointmentSchema", () => {
  it("requiere appointmentId e idempotencyKey", () => {
    expect(updateAppointmentSchema.safeParse({ appointmentId: "x" }).success).toBe(false);
    expect(
      updateAppointmentSchema.safeParse({
        appointmentId: "x",
        idempotencyKey: "11111111-2222-3333-4444-555555555555",
        startAt: "2026-12-15T11:00:00+01:00",
      }).success,
    ).toBe(true);
  });
});

describe("chatRequestSchema", () => {
  it("acepta historial de mensajes válido", () => {
    const parsed = chatRequestSchema.parse({
      conversationId: "conv-12345678",
      messages: [
        { role: "user", content: "Hola" },
        { role: "assistant", content: "¡Hola!" },
      ],
    });
    expect(parsed.messages).toHaveLength(2);
  });

  it("rechaza historial vacío o roles desconocidos", () => {
    expect(
      chatRequestSchema.safeParse({ conversationId: "conv-12345678", messages: [] })
        .success,
    ).toBe(false);
    expect(
      chatRequestSchema.safeParse({
        conversationId: "conv-12345678",
        messages: [{ role: "bot", content: "x" }],
      }).success,
    ).toBe(false);
  });
});
