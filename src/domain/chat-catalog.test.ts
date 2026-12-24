import { describe, expect, it } from "vitest";
import { SERVICES } from "@/shared/config/salon";
import { serviceCatalogText } from "./chat-catalog";

/**
 * Tests del catálogo en texto plano del asistente: formato único (nombre y
 * duración, sin descripciones), complementos aparte y nombres exactos del
 * config (con sus tildes) — la IA lo copia tal cual.
 */
describe("serviceCatalogText", () => {
  const text = serviceCatalogText();

  it("lista todos los servicios base con nombre y duración exactos", () => {
    for (const service of SERVICES.filter((s) => s.kind === "base")) {
      expect(text).toContain(`• ${service.name} · ${service.durationMinutes} min`);
    }
  });

  it("coloca el complemento en su apartado, con + en la duración", () => {
    const addon = SERVICES.find((s) => s.kind === "addon")!;
    expect(text).toContain("\nComplemento:");
    expect(text).toContain(`• ${addon.name} · +${addon.durationMinutes} min`);
    // El complemento no se mezcla con los servicios reservables.
    const [base, complement] = text.split("Complemento:");
    expect(base).not.toContain(addon.name);
    expect(complement).not.toContain("Manicura básica");
  });

  it("es texto plano: sin Markdown ni descripciones", () => {
    expect(text).not.toMatch(/[*#_]/);
    expect(text).not.toContain("—");
    expect(text.split("\n").length).toBe(SERVICES.length + 3); // cabecera + hueco + "Complemento:"
  });

  it("los nombres salen con sus tildes y ñ", () => {
    expect(text).toContain("Manicura semipermanente");
    expect(text).toContain("Extensión de uñas");
    expect(text).toContain("Relleno de uñas");
  });
});
