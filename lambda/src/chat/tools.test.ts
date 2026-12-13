import { describe, expect, it } from "vitest";
import { executeTool, TOOL_DEFINITIONS, TOOL_SPECS } from "./tools";

describe("TOOL_DEFINITIONS", () => {
  it("expone las cinco herramientas aprobadas", () => {
    expect(TOOL_SPECS.map((t) => t.name)).toEqual([
      "list_services",
      "search_availability",
      "create_reservation",
      "update_reservation",
      "cancel_reservation",
    ]);
    // Formato que consume Bedrock: toolSpec con esquema JSON de entrada.
    expect(TOOL_DEFINITIONS).toHaveLength(5);
    for (const tool of TOOL_DEFINITIONS) {
      expect(tool.toolSpec?.inputSchema).toBeDefined();
    }
  });
});

describe("executeTool", () => {
  const ctx = { conversationId: "conv-test-123", toolUseId: "tool-use-1" };

  it("list_services devuelve el catálogo sin tocar DynamoDB", async () => {
    const result = await executeTool("list_services", {}, ctx);
    expect(result.status).toBe("ok");
    expect(Array.isArray(result.services)).toBe(true);
    expect((result.salon as { fictitiousConfig: boolean }).fictitiousConfig).toBe(true);
  });

  it("valida la entrada antes de tocar la agenda", async () => {
    const result = await executeTool(
      "search_availability",
      { date: "no-es-fecha", serviceId: "manicura-basica" },
      ctx,
    );
    expect(result.status).toBe("error");
    expect(result.code).toBe("validation_error");
    expect(result.confirmed).toBe(false);
  });

  it("rechaza create_reservation con teléfono inválido (sin guardar nada)", async () => {
    const result = await executeTool(
      "create_reservation",
      {
        customerName: "Ana",
        customerPhone: "abc",
        serviceId: "manicura-basica",
        startAt: "2026-12-15T10:00:00+01:00",
      },
      ctx,
    );
    expect(result.status).toBe("error");
    expect(result.code).toBe("validation_error");
    expect(result.confirmed).toBe(false);
  });

  it("rechaza herramientas desconocidas", async () => {
    const result = await executeTool("borrar_todo", {}, ctx);
    expect(result.status).toBe("error");
    expect(result.code).toBe("unknown_tool");
  });
});
