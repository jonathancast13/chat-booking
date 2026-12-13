import { describe, expect, it } from "vitest";
import { resolveDuration } from "./booking";

describe("resolveDuration", () => {
  it("calcula la duración de un servicio base sin addons", () => {
    const result = resolveDuration("manicura-basica", []);
    expect(result).toMatchObject({ ok: true, totalDurationMinutes: 45 });
  });

  it("suma los addons al servicio base", () => {
    const result = resolveDuration("manicura-basica", ["nail-art-sencillo"]);
    expect(result).toMatchObject({ ok: true, totalDurationMinutes: 75 });
  });

  it("rechaza un servicio inexistente", () => {
    const result = resolveDuration("servicio-inventado", []);
    expect(result).toMatchObject({ ok: false });
  });

  it("rechaza reservar un addon como servicio base", () => {
    const result = resolveDuration("nail-art-sencillo", []);
    expect(result).toMatchObject({ ok: false });
  });

  it("rechaza un addon inexistente", () => {
    const result = resolveDuration("manicura-basica", ["addon-inventado"]);
    expect(result).toMatchObject({ ok: false });
  });

  it("rechaza addons duplicados", () => {
    const result = resolveDuration("manicura-basica", ["nail-art-sencillo", "nail-art-sencillo"]);
    expect(result).toMatchObject({ ok: false });
  });

  it("rechaza usar un servicio base como addon", () => {
    const result = resolveDuration("manicura-basica", ["extension-unas"]);
    expect(result).toMatchObject({ ok: false });
  });
});
