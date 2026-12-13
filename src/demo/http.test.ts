import { afterEach, describe, expect, it } from "vitest";
import { chatRequestSchema } from "@/shared/schemas";
import { bookingFailureResponse, demoGuard, isResponse, json, parseBody, validationError } from "./http";

/**
 * Tests de los helpers HTTP del modo demo: mismo contrato de errores que
 * la API real (códigos por código de fallo y `confirmed: false`).
 */

afterEach(() => {
  delete process.env.NEXT_PUBLIC_DEMO_MODE;
});

describe("json", () => {
  it("devuelve una Response JSON con el estado indicado", async () => {
    const response = json(201, { ok: true });
    expect(response.status).toBe(201);
    expect(response.headers.get("content-type")).toContain("application/json");
    await expect(response.json()).resolves.toEqual({ ok: true });
  });
});

describe("demoGuard", () => {
  it("permite pasar con el modo demo activado", () => {
    process.env.NEXT_PUBLIC_DEMO_MODE = "true";
    expect(demoGuard()).toBeNull();
  });

  it("responde 503 cuando el modo demo está desactivado", async () => {
    delete process.env.NEXT_PUBLIC_DEMO_MODE;
    const guard = demoGuard();
    expect(guard).not.toBeNull();
    if (!guard) return;
    expect(guard.status).toBe(503);
    const body = (await guard.json()) as { error: string };
    expect(body.error).toBe("demo_disabled");
  });
});

describe("bookingFailureResponse", () => {
  it("mapea cada código de fallo a su estado HTTP", () => {
    expect(bookingFailureResponse({ code: "validation_error", message: "m", confirmed: false }).status).toBe(400);
    expect(bookingFailureResponse({ code: "invalid_start", message: "m", confirmed: false }).status).toBe(400);
    expect(bookingFailureResponse({ code: "not_found", message: "m", confirmed: false }).status).toBe(404);
    expect(bookingFailureResponse({ code: "phone_mismatch", message: "m", confirmed: false }).status).toBe(403);
    expect(bookingFailureResponse({ code: "slot_unavailable", message: "m", confirmed: false }).status).toBe(409);
    expect(bookingFailureResponse({ code: "policy_lead_time", message: "m", confirmed: false }).status).toBe(409);
    expect(bookingFailureResponse({ code: "storage_error", message: "m", confirmed: false }).status).toBe(503);
    expect(bookingFailureResponse({ code: "desconocido", message: "m", confirmed: false }).status).toBe(500);
  });

  it("siempre responde confirmed: false", async () => {
    const response = bookingFailureResponse({
      code: "slot_unavailable",
      message: "Ese horario ya no está disponible.",
      confirmed: false,
    });
    const body = (await response.json()) as { confirmed: boolean; error: string };
    expect(body.confirmed).toBe(false);
    expect(body.error).toBe("slot_unavailable");
  });
});

describe("parseBody", () => {
  it("parsea un JSON válido", async () => {
    const request = new Request("http://localhost/api", {
      method: "POST",
      body: JSON.stringify({ hola: "mundo" }),
    });
    const result = await parseBody<{ hola: string }>(request);
    expect(isResponse(result)).toBe(false);
    if (isResponse(result)) return;
    expect(result.hola).toBe("mundo");
  });

  it("devuelve 400 si el cuerpo no es JSON válido", async () => {
    const request = new Request("http://localhost/api", {
      method: "POST",
      body: "esto no es json",
    });
    const result = await parseBody(request);
    expect(isResponse(result)).toBe(true);
    if (!isResponse(result)) return;
    expect(result.status).toBe(400);
  });

  it("devuelve 400 si falta el cuerpo", async () => {
    const request = new Request("http://localhost/api", { method: "POST" });
    const result = await parseBody(request);
    expect(isResponse(result)).toBe(true);
    if (!isResponse(result)) return;
    expect(result.status).toBe(400);
  });
});

describe("validationError", () => {
  it("devuelve 400 con el motivo de validación (sin datos personales)", async () => {
    const parsed = chatRequestSchema.safeParse({ conversationId: "corto", messages: [] });
    expect(parsed.success).toBe(false);
    if (parsed.success) return;

    const response = validationError(parsed.error);
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string; message: string };
    expect(body.error).toBe("validation_error");
    expect(body.message).toContain("conversationId");
  });
});
