import { describe, expect, it } from "vitest";
import { normalizePhone } from "./phone";

describe("normalizePhone", () => {
  it("elimina espacios y conserva el prefijo +34", () => {
    expect(normalizePhone("+34 600 123 456")).toBe("+34600123456");
  });

  it("asume España (+34) para móviles de 9 dígitos sin prefijo", () => {
    expect(normalizePhone("600 123 456")).toBe("+34600123456");
    expect(normalizePhone("600.123.456")).toBe("+34600123456");
    expect(normalizePhone("600-123-456")).toBe("+34600123456");
  });

  it("conserva otros prefijos internacionales", () => {
    expect(normalizePhone("+33 6 12 34 56 78")).toBe("+33612345678");
  });
});
