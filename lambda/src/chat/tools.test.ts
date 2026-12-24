import { describe, expect, it, vi, type Mock } from "vitest";
import { serviceCatalogText } from "@/domain/chat-catalog";
import { addDaysToDateKey } from "@/domain/schedule";
import { isoWithOffset, localDateKey, zonedToUtc } from "@/domain/timezone";
import { SALON_TIMEZONE } from "@/shared/config/salon";
import { normalizePhone } from "@/shared/phone";
import * as repo from "../repository/db";
import { executeTool, TOOL_DEFINITIONS, TOOL_SPECS } from "./tools";

// El repositorio se moca: estos tests no tocan DynamoDB.
vi.mock("../repository/db", () => ({
  listAppointments: vi.fn(),
}));

describe("TOOL_DEFINITIONS", () => {
  it("expone las seis herramientas aprobadas", () => {
    expect(TOOL_SPECS.map((t) => t.name)).toEqual([
      "list_services",
      "search_availability",
      "find_appointments",
      "create_reservation",
      "update_reservation",
      "cancel_reservation",
    ]);
    // Formato que consume Bedrock: toolSpec con esquema JSON de entrada.
    expect(TOOL_DEFINITIONS).toHaveLength(6);
    for (const tool of TOOL_DEFINITIONS) {
      expect(tool.toolSpec?.inputSchema).toBeDefined();
    }
  });
});

describe("executeTool", () => {
  const ctx = { conversationId: "conv-test-123", toolUseId: "tool-use-1" };

  it("list_services devuelve el catálogo, la fecha actual y sin tocar DynamoDB", async () => {
    const result = await executeTool("list_services", {}, ctx);
    expect(result.status).toBe("ok");
    expect(Array.isArray(result.services)).toBe(true);
    expect((result.salon as { fictitiousConfig: boolean }).fictitiousConfig).toBe(true);
    // Fecha actual (zona del salón) y próximos días para el modelo.
    expect(result.today).toBe(localDateKey(new Date(), SALON_TIMEZONE));
    const nextDays = result.nextDays as Array<{ date: string; open: string | null }>;
    expect(nextDays).toHaveLength(7);
    expect(nextDays[0].date).toBe(result.today);
    for (const day of nextDays) {
      expect(day.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    // Catálogo en texto plano para que la IA lo copie tal cual.
    expect(result.catalogText).toBe(serviceCatalogText());
    expect(String(result.catalogText)).toContain("Manicura básica · 45 min");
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

  it("find_appointments valida el teléfono antes de consultar", async () => {
    const result = await executeTool(
      "find_appointments",
      { customerPhone: "abc" },
      ctx,
    );
    expect(result.status).toBe("error");
    expect(result.code).toBe("validation_error");
    expect(repo.listAppointments).not.toHaveBeenCalled();
  });

  it("find_appointments devuelve solo las citas futuras de ese teléfono", async () => {
    const today = localDateKey(new Date(), SALON_TIMEZONE);
    const dateKey = addDaysToDateKey(today, 3);
    const startAt = isoWithOffset(zonedToUtc(dateKey, "10:00", SALON_TIMEZONE), SALON_TIMEZONE);
    const phone = normalizePhone("600 123 456");

    (repo.listAppointments as Mock).mockResolvedValue([
      {
        id: "appt-mia",
        startAt,
        durationMinutes: 45,
        serviceId: "manicura-basica",
        addonIds: [],
        customerName: "Ana",
        customerPhone: phone,
        status: "confirmed",
        attendance: "pending",
        source: "chat",
        createdAt: "",
        updatedAt: "",
      },
      {
        id: "appt-de-otra",
        startAt: isoWithOffset(zonedToUtc(dateKey, "12:00", SALON_TIMEZONE), SALON_TIMEZONE),
        durationMinutes: 45,
        serviceId: "manicura-basica",
        addonIds: [],
        customerName: "Bea",
        customerPhone: "+34699999999",
        status: "confirmed",
        attendance: "pending",
        source: "manual",
        createdAt: "",
        updatedAt: "",
      },
      {
        id: "appt-cancelada",
        startAt: isoWithOffset(zonedToUtc(dateKey, "13:00", SALON_TIMEZONE), SALON_TIMEZONE),
        durationMinutes: 45,
        serviceId: "manicura-basica",
        addonIds: [],
        customerName: "Ana",
        customerPhone: phone,
        status: "cancelled",
        attendance: "pending",
        source: "chat",
        createdAt: "",
        updatedAt: "",
      },
    ]);

    const result = await executeTool(
      "find_appointments",
      { customerPhone: "600 123 456" },
      ctx,
    );
    expect(result.status).toBe("ok");
    expect(result.count).toBe(1);
    const appointments = result.appointments as Array<{
      appointmentId: string;
      date: string;
      time: string;
      serviceId: string;
      withinLeadTime: boolean;
    }>;
    expect(appointments[0].appointmentId).toBe("appt-mia");
    expect(appointments[0].date).toBe(dateKey);
    expect(appointments[0].time).toBe("10:00");
    expect(appointments[0].serviceId).toBe("manicura-basica");
    expect(appointments[0].withinLeadTime).toBe(false);
  });

  it("find_appointments marca las citas dentro de la política de 12 horas", async () => {
    const soonAt = new Date(Date.now() + 6 * 3600 * 1000).toISOString();
    (repo.listAppointments as Mock).mockResolvedValue([
      {
        id: "appt-soon",
        startAt: soonAt,
        durationMinutes: 45,
        serviceId: "manicura-basica",
        addonIds: [],
        customerName: "Ana",
        customerPhone: normalizePhone("600 123 456"),
        status: "confirmed",
        attendance: "pending",
        source: "chat",
        createdAt: "",
        updatedAt: "",
      },
    ]);

    const result = await executeTool(
      "find_appointments",
      { customerPhone: "600 123 456" },
      ctx,
    );
    const appointments = result.appointments as Array<{ withinLeadTime: boolean }>;
    expect(appointments[0].withinLeadTime).toBe(true);
  });

  it("rechaza herramientas desconocidas", async () => {
    const result = await executeTool("borrar_todo", {}, ctx);
    expect(result.status).toBe("error");
    expect(result.code).toBe("unknown_tool");
  });
});
