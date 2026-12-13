import { SERVICES, type SalonService } from "@/shared/config/salon";

/**
 * Resolución de la duración total de una cita: servicio base + addons.
 * Validación pura, compartida por el chat y por el panel.
 */

export type DurationResolution =
  | {
      ok: true;
      service: SalonService;
      addons: SalonService[];
      totalDurationMinutes: number;
    }
  | { ok: false; message: string };

export function resolveDuration(
  serviceId: string,
  addonIds: string[] = [],
  services: SalonService[] = SERVICES,
): DurationResolution {
  const service = services.find((s) => s.id === serviceId);
  if (!service) {
    return { ok: false, message: `El servicio "${serviceId}" no existe.` };
  }
  if (service.kind !== "base") {
    return { ok: false, message: `"${service.name}" es un complemento, no un servicio base.` };
  }

  const addons: SalonService[] = [];
  for (const addonId of addonIds) {
    if (addons.some((a) => a.id === addonId)) {
      return { ok: false, message: `Complemento duplicado: ${addonId}.` };
    }
    const addon = services.find((s) => s.id === addonId);
    if (!addon) {
      return { ok: false, message: `El complemento "${addonId}" no existe.` };
    }
    if (addon.kind !== "addon") {
      return { ok: false, message: `"${addon.name}" no es un complemento.` };
    }
    addons.push(addon);
  }

  const totalDurationMinutes =
    service.durationMinutes + addons.reduce((sum, a) => sum + a.durationMinutes, 0);

  return { ok: true, service, addons, totalDurationMinutes };
}
