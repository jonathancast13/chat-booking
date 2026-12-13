import { describe, expect, it } from "vitest";
import type { Appointment } from "@/shared/types";
import { aggregateMetrics } from "./metrics";

/** Instante de referencia: 2026-12-15T12:00:00Z. */
const NOW = Date.parse("2026-12-15T12:00:00.000Z");

function make(overrides: Partial<Appointment> = {}): Appointment {
  return {
    id: "appt-1",
    startAt: "2026-12-14T10:00:00+01:00",
    durationMinutes: 45,
    serviceId: "manicura-basica",
    addonIds: [],
    customerName: "Ana",
    customerPhone: "+34600123456",
    status: "confirmed",
    attendance: "pending",
    source: "chat",
    createdAt: "2026-12-10T10:00:00.000Z",
    updatedAt: "2026-12-10T10:00:00.000Z",
    ...overrides,
  };
}

describe("aggregateMetrics", () => {
  it("agrupa por servicio, origen y mes", () => {
    const result = aggregateMetrics(
      [
        make({ id: "a", serviceId: "manicura-basica", source: "chat" }),
        make({ id: "b", serviceId: "extension-unas", source: "manual" }),
        make({ id: "c", serviceId: "manicura-basica", source: "chat" }),
      ],
      NOW,
    ) as Record<string, Record<string, number>>;

    expect(result.byService).toEqual({
      "manicura-basica": 2,
      "extension-unas": 1,
    });
    expect(result.bySource).toEqual({ chat: 2, manual: 1 });
    expect(result.byMonth).toEqual({ "2026-12": 3 });
  });

  it("cuenta canceladas y modificadas", () => {
    const result = aggregateMetrics(
      [
        make({ id: "a", status: "cancelled" }),
        make({
          id: "b",
          updatedAt: "2026-12-12T10:00:00.000Z", // > 1 s tras createdAt
        }),
      ],
      NOW,
    ) as { totals: Record<string, number> };

    expect(result.totals).toMatchObject({
      appointments: 2,
      confirmed: 1,
      cancelled: 1,
      modified: 1,
    });
  });

  it("la asistencia solo incluye citas terminadas y excluye las futuras", () => {
    const result = aggregateMetrics(
      [
        // Terminada (14 dic) con asistencia marcada.
        make({ id: "past-attended", attendance: "attended" }),
        make({ id: "past-noshow", attendance: "no_show" }),
        make({ id: "past-pending", attendance: "pending" }),
        // Futura (16 dic): NO debe entrar en la muestra.
        make({
          id: "future",
          startAt: "2026-12-16T10:00:00+01:00",
          attendance: "attended",
        }),
        // Cancelada pasada: tampoco cuenta en la muestra.
        make({ id: "cancelled-past", status: "cancelled" }),
      ],
      NOW,
    ) as { attendance: Record<string, unknown>; pendingPastAttendance: number };

    expect(result.attendance).toMatchObject({
      sampleSize: 3,
      attended: 1,
      noShow: 1,
      pending: 1,
      excludesFutureAppointments: true,
    });
    expect(result.attendance.attendedRate).toBeCloseTo(1 / 3, 4);
    expect(result.attendance.noShowRate).toBeCloseTo(1 / 3, 4);
    expect(result.pendingPastAttendance).toBe(1);
  });

  it("con muestra vacía las tasas son null (nunca 0 % engañoso)", () => {
    const result = aggregateMetrics(
      [make({ startAt: "2026-12-20T10:00:00+01:00" })],
      NOW,
    ) as { attendance: Record<string, unknown> };

    expect(result.attendance.sampleSize).toBe(0);
    expect(result.attendance.attendedRate).toBeNull();
    expect(result.attendance.noShowRate).toBeNull();
  });
});
