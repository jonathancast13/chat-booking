import { describe, expect, it } from "vitest";
import { filterFreeStarts } from "./availability";
import { generateStartCandidates } from "./schedule";

const MONDAY = "2026-12-14";

describe("filterFreeStarts", () => {
  const candidates45 = generateStartCandidates(MONDAY, 45);

  it("devuelve todos los candidatos si no hay reservas", () => {
    expect(filterFreeStarts(candidates45, 45, new Set())).toEqual(candidates45);
  });

  it("elimina los inicios cuya ocupación choca con un slot reclamado", () => {
    // Reserva existente a las 10:00 (45 min): ocupa 10:00–10:50 en rejilla.
    const claimed = new Set([
      "10:00",
      "10:10",
      "10:20",
      "10:30",
      "10:40",
      "10:50",
    ]);
    const free = filterFreeStarts(candidates45, 45, claimed);

    expect(free[0]).toBe("2026-12-14T11:00:00+01:00");
    // Excluidos: 10:10, 10:20, 10:30, 10:40, 10:50 y 11:00 (6 inicios).
    expect(free).toHaveLength(candidates45.length - 6);
    // Ningún inicio libre toca un slot reclamado.
    expect(free.some((f) => f.endsWith("T10:00:00+01:00"))).toBe(false);
  });

  it("con servicio de 120 min bloquea más inicios que uno de 45 min", () => {
    const candidates120 = generateStartCandidates(MONDAY, 120);
    const claimed = new Set(["11:00"]); // cita corta ajenamente reservada
    const free45 = filterFreeStarts(candidates45, 45, claimed);
    const free120 = filterFreeStarts(candidates120, 120, claimed);

    // 11:00 choca en ambos; 11:10..12:00 solo chocan con la de 120 min.
    expect(free45.length - free120.length).toBeGreaterThan(0);
  });
});
