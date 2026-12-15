import { describe, expect, it } from "vitest";
import type { Appointment } from "@/shared/types";
import {
  addDays,
  appointmentDateKey,
  appointmentsOnDate,
  dayLabel,
  monthBounds,
  monthGrid,
  monthKeyOf,
  monthTitle,
  shiftMonth,
  todayKey,
  weekdayKey,
} from "./calendar";

/**
 * Tests de la lógica del calendario. Sin fechas hardcodeadas: todo se deriva
 * de `todayKey()` para que pasen en cualquier fecha de ejecución.
 */

function appointment(
  overrides: Partial<Appointment> & Pick<Appointment, "startAt">,
): Appointment {
  return {
    id: "apt-1",
    durationMinutes: 60,
    serviceId: "manicura-basica",
    addonIds: [],
    customerName: "Cliente",
    customerPhone: "+34 600 000 000",
    status: "confirmed",
    attendance: "pending",
    source: "chat",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("monthBounds", () => {
  it("devuelve el primer y último día del mes", () => {
    const month = monthKeyOf(todayKey());
    const { from, to } = monthBounds(month);
    expect(from).toBe(`${month}-01`);
    expect(monthKeyOf(to)).toBe(month);
    // El día siguiente al último ya es otro mes.
    expect(monthKeyOf(addDays(to, 1))).toBe(shiftMonth(month, 1));
  });

  it("funciona en febrero de un año bisiesto", () => {
    expect(monthBounds("2024-02").to).toBe("2024-02-29");
    expect(monthBounds("2023-02").to).toBe("2023-02-28");
  });
});

describe("shiftMonth", () => {
  it("avanza y retrocede meses cruzando el año", () => {
    const month = monthKeyOf(todayKey());
    expect(shiftMonth(month, 12)).toBe(`${Number(month.slice(0, 4)) + 1}-${month.slice(5)}`);
    expect(shiftMonth(shiftMonth(month, 1), -1)).toBe(month);
  });
});

describe("monthGrid", () => {
  const month = monthKeyOf(todayKey());
  const days = monthGrid(month);

  it("devuelve 6 semanas de lunes a domingo", () => {
    expect(days).toHaveLength(42);
    expect(weekdayKey(days[0].date)).toBe("mon");
    expect(weekdayKey(days[41].date)).toBe("sun");
  });

  it("incluye todos los días del mes exactamente una vez", () => {
    const inMonth = days.filter((d) => d.inMonth);
    const { from, to } = monthBounds(month);
    expect(inMonth[0].date).toBe(from);
    expect(inMonth[inMonth.length - 1].date).toBe(to);
    const unique = new Set(days.map((d) => d.date));
    expect(unique.size).toBe(42);
  });

  it("marca el día de hoy", () => {
    const today = days.find((d) => d.isToday);
    expect(today?.date).toBe(todayKey());
  });

  it("cuenta solo las citas confirmadas (las canceladas no cuentan)", () => {
    const date = addDays(todayKey(), 1);
    const grid = monthGrid(monthKeyOf(date), [
      appointment({ id: "a", startAt: `${date}T12:00:00+01:00` }),
      appointment({
        id: "b",
        startAt: `${date}T13:00:00+01:00`,
        status: "cancelled",
      }),
    ]);
    expect(grid.find((d) => d.date === date)?.count).toBe(1);
  });

  it("cuenta asistencia pendiente solo de citas ya terminadas", () => {
    const past = addDays(todayKey(), -3);
    const future = addDays(todayKey(), 3);
    const pastGrid = monthGrid(monthKeyOf(past), [
      appointment({ id: "past", startAt: `${past}T10:00:00+01:00` }),
      appointment({
        id: "done",
        startAt: `${past}T11:00:00+01:00`,
        attendance: "attended",
      }),
      appointment({
        id: "cancelled",
        startAt: `${past}T12:00:00+01:00`,
        status: "cancelled",
      }),
    ]);
    const futureGrid = monthGrid(monthKeyOf(future), [
      appointment({ id: "future", startAt: `${future}T10:00:00+01:00` }),
    ]);
    expect(pastGrid.find((d) => d.date === past)?.pendingAttendance).toBe(1);
    expect(futureGrid.find((d) => d.date === future)?.pendingAttendance).toBe(0);
  });
});

describe("fechas y etiquetas", () => {
  it("addDays cruza fin de mes y de año", () => {
    const month = monthKeyOf(todayKey());
    const firstOfMonth = monthBounds(month).from;
    expect(addDays(firstOfMonth, -1)).toBe(monthBounds(shiftMonth(month, -1)).to);
    expect(monthKeyOf(addDays(firstOfMonth, -1))).toBe(shiftMonth(month, -1));
  });

  it("monthTitle en español con inicial mayúscula", () => {
    expect(monthTitle(monthKeyOf(todayKey()))).toMatch(/^[A-ZÁÉÍÓÚ]\S+ de \d{4}$/);
  });

  it("dayLabel incluye el día de la semana", () => {
    expect(dayLabel(todayKey())).toMatch(/^(Lunes|Martes|Miércoles|Jueves|Viernes|Sábado|Domingo) /);
  });

  it("appointmentsOnDate agrupa por fecha local del salón", () => {
    const date = addDays(todayKey(), 2);
    const list = [
      appointment({ id: "x", startAt: `${date}T09:00:00+01:00` }),
      appointment({ id: "y", startAt: `${addDays(date, 1)}T09:00:00+01:00` }),
    ];
    expect(appointmentsOnDate(list, date).map((a) => a.id)).toEqual(["x"]);
    expect(appointmentDateKey(list[0].startAt)).toBe(date);
  });
});
