import { describe, expect, it } from "vitest";
import {
  generateStartCandidates,
  occupancyInterval,
  occupancySlotKeys,
  rangesOverlap,
  validateStart,
} from "./schedule";
import {
  isoWithOffset,
  localDateKey,
  weekdayOfLocalDate,
  zonedToUtc,
} from "./timezone";

// Fechas de prueba: 2026-12-14 es lunes, 2026-12-12 sábado, 2026-12-13 domingo.
const MONDAY = "2026-12-14";
const SATURDAY = "2026-12-12";
const SUNDAY = "2026-12-13";
const SUMMER = "2026-07-13"; // lernes en horario de verano (CEST, +02:00)

describe("timezone", () => {
  it("convierte hora local a instante UTC en invierno (CET +01:00)", () => {
    expect(zonedToUtc(MONDAY, "10:00", "Europe/Madrid").toISOString()).toBe(
      "2026-12-14T09:00:00.000Z",
    );
  });

  it("convierte hora local a instante UTC en verano (CEST +02:00)", () => {
    expect(zonedToUtc(SUMMER, "10:00", "Europe/Madrid").toISOString()).toBe(
      "2026-07-13T08:00:00.000Z",
    );
  });

  it("devuelve ISO con offset local", () => {
    const instant = zonedToUtc(MONDAY, "10:00", "Europe/Madrid");
    expect(isoWithOffset(instant, "Europe/Madrid")).toBe("2026-12-14T10:00:00+01:00");
    const summer = zonedToUtc(SUMMER, "10:00", "Europe/Madrid");
    expect(isoWithOffset(summer, "Europe/Madrid")).toBe("2026-07-13T10:00:00+02:00");
  });

  it("identifica el día de la semana de una fecha local", () => {
    expect(weekdayOfLocalDate(MONDAY, "Europe/Madrid")).toBe("mon");
    expect(weekdayOfLocalDate(SATURDAY, "Europe/Madrid")).toBe("sat");
    expect(weekdayOfLocalDate(SUNDAY, "Europe/Madrid")).toBe("sun");
  });

  it("devuelve la fecha local de un instante", () => {
    expect(localDateKey(new Date("2026-12-14T09:00:00Z"), "Europe/Madrid")).toBe(MONDAY);
    // 23:30 UTC del sábado es domingo local
    expect(localDateKey(new Date("2026-12-12T23:30:00Z"), "Europe/Madrid")).toBe(SUNDAY);
  });
});

describe("generateStartCandidates", () => {
  it("lunes: de 10:00 a 18:10 en pasos de 10 min para servicio de 45 min", () => {
    const candidates = generateStartCandidates(MONDAY, 45);
    expect(candidates[0]).toBe("2026-12-14T10:00:00+01:00");
    expect(candidates[candidates.length - 1]).toBe("2026-12-14T18:10:00+01:00");
    // 18:10 + 45 = 18:55 ≤ 19:00; 18:20 + 45 = 19:05 > 19:00
    expect(candidates).toHaveLength(50);
  });

  it("sábado: cierra a las 14:00", () => {
    const candidates = generateStartCandidates(SATURDAY, 45);
    expect(candidates[0]).toBe("2026-12-12T10:00:00+01:00");
    expect(candidates[candidates.length - 1]).toBe("2026-12-12T13:10:00+01:00");
    expect(candidates).toHaveLength(20);
  });

  it("domingo: cerrado, sin candidatos", () => {
    expect(generateStartCandidates(SUNDAY, 45)).toEqual([]);
  });

  it("extensión de 120 min: último inicio 12:00 el sábado", () => {
    const candidates = generateStartCandidates(SATURDAY, 120);
    expect(candidates[candidates.length - 1]).toBe("2026-12-12T12:00:00+01:00");
  });
});

describe("validateStart", () => {
  /** ISO con offset correcto para la fecha/hora local dadas. */
  function iso(dateKey: string, hhmm: string): string {
    return isoWithOffset(zonedToUtc(dateKey, hhmm, "Europe/Madrid"), "Europe/Madrid");
  }

  it("acepta un inicio futuro alineado a la rejilla dentro del horario", () => {
    expect(validateStart(iso(nextWeekday("mon"), "10:00"), 45)).toEqual({ valid: true });
  });

  it("rechaza inicios no alineados a la rejilla", () => {
    expect(validateStart(iso(nextWeekday("mon"), "10:05"), 45)).toEqual({
      valid: false,
      reason: "grid_misaligned",
    });
  });

  it("rechaza inicios que terminan después del cierre o antes de abrir", () => {
    expect(validateStart(iso(nextWeekday("mon"), "18:20"), 45)).toEqual({
      valid: false,
      reason: "outside_opening_hours",
    });
    expect(validateStart(iso(nextWeekday("mon"), "09:00"), 45)).toEqual({
      valid: false,
      reason: "outside_opening_hours",
    });
  });

  it("rechaza domingos (cerrado)", () => {
    expect(validateStart(iso(nextWeekday("sun"), "10:00"), 45)).toEqual({
      valid: false,
      reason: "closed",
    });
  });

  it("rechaza inicios en el pasado", () => {
    expect(validateStart(iso("2020-01-06", "10:00"), 45)).toEqual({
      valid: false,
      reason: "in_the_past",
    });
  });
});

describe("ocupación y slots", () => {
  it("manicura básica 45 min reclama 6 slots (45+10=55 → 60 min en rejilla)", () => {
    const keys = occupancySlotKeys("2026-12-14T10:00:00+01:00", 45);
    expect(keys).toEqual([
      "SLOT#2026-12-14#10:00",
      "SLOT#2026-12-14#10:10",
      "SLOT#2026-12-14#10:20",
      "SLOT#2026-12-14#10:30",
      "SLOT#2026-12-14#10:40",
      "SLOT#2026-12-14#10:50",
    ]);
  });

  it("un inicio en 11:00 no se solapa con la ocupación de 10:00 + 45 min", () => {
    const a = occupancySlotKeys("2026-12-14T10:00:00+01:00", 45);
    const b = occupancySlotKeys("2026-12-14T11:00:00+01:00", 45);
    expect(a.some((k) => b.includes(k))).toBe(false);
  });

  it("un inicio en 10:50 (no permitido por la rejilla del margen) chocaría", () => {
    const a = occupancySlotKeys("2026-12-14T10:00:00+01:00", 45);
    const b = occupancySlotKeys("2026-12-14T10:50:00+01:00", 45);
    expect(a.some((k) => b.includes(k))).toBe(true);
  });

  it("extensión 120 min: 13 slots y el siguiente inicio válido es 12:10", () => {
    const a = occupancySlotKeys("2026-12-14T10:00:00+01:00", 120);
    expect(a).toHaveLength(13);
    expect(a[12]).toBe("SLOT#2026-12-14#12:00");
    const b = occupancySlotKeys("2026-12-14T12:10:00+01:00", 45);
    expect(a.some((k) => b.includes(k))).toBe(false);
  });

  it("el intervalo de ocupación incluye duración + margen redondeado a rejilla", () => {
    const { startMs, endMs } = occupancyInterval("2026-12-14T10:00:00+01:00", 45);
    expect(endMs - startMs).toBe(60 * 60000); // 45 + 10 = 55 → 60 min
  });

  it("rangesOverlap: contiguos no solapan, solapados sí", () => {
    const a = { startMs: 0, endMs: 60 };
    const b = { startMs: 60, endMs: 120 };
    const c = { startMs: 30, endMs: 90 };
    expect(rangesOverlap(a, b)).toBe(false);
    expect(rangesOverlap(a, c)).toBe(true);
  });
});

/** Próximo día futuro con la semana dada (para tests con fechas estables). */
function nextWeekday(target: "mon" | "sun"): string {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  const targetIdx = target === "mon" ? 1 : 0;
  do {
    d.setDate(d.getDate() + 1);
  } while (d.getDay() !== targetIdx);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}
