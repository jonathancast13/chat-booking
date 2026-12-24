import { SERVICES } from "@/shared/config/salon";

/**
 * Catálogo de servicios en texto plano del asistente (modo básico, IA y
 * demo): un único formato, sin descripciones — nombre y duración —, con los
 * complementos aparte. La IA lo copia tal cual (lo recibe en `list_services`
 * como `catalogText`), así los nombres salen siempre iguales, con sus tildes.
 */
export function serviceCatalogText(): string {
  const lines = ["Estos son nuestros servicios:"];
  for (const service of SERVICES.filter((s) => s.kind === "base")) {
    lines.push(`• ${service.name} · ${service.durationMinutes} min`);
  }
  const addons = SERVICES.filter((s) => s.kind === "addon");
  if (addons.length > 0) {
    lines.push("", "Complemento:");
    for (const addon of addons) {
      lines.push(`• ${addon.name} · +${addon.durationMinutes} min`);
    }
  }
  return lines.join("\n");
}
