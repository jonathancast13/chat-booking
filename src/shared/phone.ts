/**
 * Normalización de teléfonos para almacenamiento.
 * Regla del MVP: se guardan solo nombre y teléfono; nunca se registran en logs.
 */

/**
 * Normaliza a formato internacional `+<dígitos>`.
 * - Elimina espacios, puntos y guiones.
 * - Si no lleva prefijo de país y tiene 9 dígitos, asume España (+34),
 *   coherente con la configuración del salón (Madrid). Documentado como
 *   suposición del MVP.
 */
export function normalizePhone(raw: string): string {
  const cleaned = raw.replace(/[\s.-]/g, "");
  if (cleaned.startsWith("+")) {
    return `+${cleaned.slice(1).replace(/\D/g, "")}`;
  }
  const digits = cleaned.replace(/\D/g, "");
  if (digits.length === 9) {
    return `+34${digits}`;
  }
  return `+${digits}`;
}
