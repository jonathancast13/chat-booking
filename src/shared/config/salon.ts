/**
 * CONFIGURACIÓN FICTICIA DE DESARROLLO — Destellos Nails
 * ---------------------------------------------------------------------------
 * ATENCIÓN: Todos los valores de este archivo son FICTICIOS y existen solo
 * para desarrollo y pruebas locales. NO deben presentarse como datos reales
 * en una versión de producción. Sustituir por configuración real (vía
 * variables de entorno o tabla de configuración) antes de cualquier despliegue
 * público.
 * ---------------------------------------------------------------------------
 */

/** Marca explícita de que la configuración es ficticia (dev local). */
export const IS_FICTITIOUS_DEV_CONFIG = true;

export const SALON_NAME = "Destellos Nails";
export const SALON_ADDRESS = "Calle de la Estrella 18, Madrid";
export const SALON_PHONE = "+34 600 123 456";

/** Zona horaria IANA de todo el salón. Toda la agenda se interpreta en esta zona. */
export const SALON_TIMEZONE = "Europe/Madrid";

/** Margen obligatorio entre citas, en minutos. */
export const APPOINTMENT_MARGIN_MINUTES = 10;

/** Días de la semana en notación corta (lunes = "mon"). */
export type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

export interface OpeningHours {
  /** Hora de apertura en formato 24h "HH:mm". */
  open: string;
  /** Hora de cierre en formato 24h "HH:mm" (fin exclusivo del último hueco). */
  close: string;
}

/**
 * Horario de apertura. `null` = cerrado ese día.
 * Lunes a viernes 10:00–19:00; sábado 10:00–14:00; domingo cerrado.
 */
export const OPENING_HOURS: Record<Weekday, OpeningHours | null> = {
  mon: { open: "10:00", close: "19:00" },
  tue: { open: "10:00", close: "19:00" },
  wed: { open: "10:00", close: "19:00" },
  thu: { open: "10:00", close: "19:00" },
  fri: { open: "10:00", close: "19:00" },
  sat: { open: "10:00", close: "14:00" },
  sun: null,
};

/**
 * POLÍTICA FICTICIA de cambios y cancelaciones:
 * solicitar con al menos 12 horas de antelación; solicitudes posteriores
 * quedan sujetas a la dueña.
 */
export const CANCEL_MIN_LEAD_HOURS = 12;

export type ServiceKind = "base" | "addon";

export interface SalonService {
  id: string;
  name: string;
  durationMinutes: number;
  /**
   * "addon" = se añade a un servicio base (p. ej. nail art +30 min).
   * "base"  = servicio principal, se reserva por sí solo.
   */
  kind: ServiceKind;
  /** Descripción corta para el catálogo público (copy del diseño). */
  description?: string;
}

/** Catálogo ficticio de servicios del salón. */
export const SERVICES: SalonService[] = [
  {
    id: "manicura-basica",
    name: "Manicura básica",
    durationMinutes: 45,
    kind: "base",
    description: "La belleza de lo esencial. Cuidado, forma y un acabado impecable.",
  },
  {
    id: "manicura-semipermanente",
    name: "Manicura semipermanente",
    durationMinutes: 60,
    kind: "base",
    description: "Color que te acompaña. Brillo y elegancia, día tras día.",
  },
  {
    id: "retirada-esmalte-semipermanente",
    name: "Retirada de esmalte semipermanente",
    durationMinutes: 30,
    kind: "base",
    description: "Una retirada delicada para cuidar la salud de tus uñas.",
  },
  {
    id: "extension-unas",
    name: "Extensión de uñas",
    durationMinutes: 120,
    kind: "base",
    description: "La longitud y la forma que imaginas, con un acabado natural.",
  },
  {
    id: "relleno-unas",
    name: "Relleno de uñas",
    durationMinutes: 90,
    kind: "base",
    description: "Renovamos tu manicura para que vuelva a sentirse perfecta.",
  },
  {
    id: "nail-art-sencillo",
    name: "Nail art sencillo",
    durationMinutes: 30,
    kind: "addon",
  },
];

export function getServiceById(id: string): SalonService | undefined {
  return SERVICES.find((s) => s.id === id);
}

/** Grano de la rejilla de citas: los inicios solo pueden caer en múltiplos de 10 min. */
export const SCHEDULE_GRID_MINUTES = 10;
