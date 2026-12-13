import { describe, expect, it } from "vitest";
import {
  chatMessageSchema,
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
  it("acepta el mensaje nuevo con su conversationId (historial en el servidor)", () => {
    const parsed = chatRequestSchema.parse({
      conversationId: "conv-12345678",
      message: "Hola, quiero reservar",
    });
    expect(parsed.message).toBe("Hola, quiero reservar");
  });

  it("rechaza message vacío o demasiado largo", () => {
    expect(
      chatRequestSchema.safeParse({ conversationId: "conv-12345678", message: "" })
        .success,
    ).toBe(false);
    expect(
      chatRequestSchema.safeParse({
        conversationId: "conv-12345678",
        message: "x".repeat(4001),
      }).success,
    ).toBe(false);
  });

  it("rechaza conversationId ausente o demasiado corto", () => {
    expect(chatRequestSchema.safeParse({ message: "hola" }).success).toBe(false);
    expect(
      chatRequestSchema.safeParse({ conversationId: "corto", message: "hola" }).success,
    ).toBe(false);
  });
});

describe("chatMessageSchema", () => {
  it("valida los roles del historial almacenado en el servidor", () => {
    expect(
      chatMessageSchema.safeParse({ role: "user", content: "hola" }).success,
    ).toBe(true);
    expect(
      chatMessageSchema.safeParse({ role: "assistant", content: "¡hola!" }).success,
    ).toBe(true);
    expect(
      chatMessageSchema.safeParse({ role: "bot", content: "x" }).success,
    ).toBe(false);
  });
});
