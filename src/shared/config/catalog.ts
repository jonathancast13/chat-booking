/**
 * CONFIGURACIÓN FICTICIA DE DESARROLLO — Catálogo de imágenes
 * ---------------------------------------------------------------------------
 * Imágenes de los servicios en `public/images/catalog/`. Son PLACEHOLDERS
 * generados para desarrollo local; sustituir por fotos reales del salón
 * reemplazando el archivo con el mismo nombre (sin tocar código).
 * ---------------------------------------------------------------------------
 *
 * Punto único de verdad de las imágenes: los componentes consultan
 * `getCatalogImage()` y nunca hardcodean rutas de imagen.
 */

export interface CatalogImage {
  /** Ruta pública de la imagen (sirve con next/image, sin remotePatterns). */
  src: string;
  /** Texto alternativo en español (accesibilidad y SEO). */
  alt: string;
}

/** Imagen de respaldo para servicios sin foto propia. */
export const CATALOG_FALLBACK: CatalogImage = {
  src: "/images/catalog/fallback.png",
  alt: "Servicio de Destellos Nails",
};

/**
 * Mapa serviceId → imagen. Los ids coinciden con `SERVICES` de salon.ts.
 * Solo los servicios base llevan foto propia; los complementos (addons)
 * usan el fallback.
 */
export const CATALOG_IMAGES: Record<string, CatalogImage> = {
  "manicura-basica": {
    src: "/images/catalog/manicura-basica.png",
    alt: "Manicura básica con esmalte nude rosa sobre toalla de crema",
  },
  "manicura-semipermanente": {
    src: "/images/catalog/manicura-semipermanente.png",
    alt: "Manicura semipermanente blanca lechosa con brillo sobre mesa de mármol",
  },
  "retirada-esmalte-semipermanente": {
    src: "/images/catalog/retirada-esmalte-semipermanente.png",
    alt: "Retirada de esmalte semipermanente con quitaesmalte suave",
  },
  "extension-unas": {
    src: "/images/catalog/extension-unas.png",
    alt: "Uñas alargadas con esmalte rosa suave y punta francesa",
  },
  "relleno-unas": {
    src: "/images/catalog/relleno-unas.png",
    alt: "Relleno de uñas con herramientas de manicura y brillo sutil",
  },
};

/** Imagen de un servicio; fallback si no hay foto propia. */
export function getCatalogImage(serviceId: string): CatalogImage {
  return CATALOG_IMAGES[serviceId] ?? CATALOG_FALLBACK;
}
