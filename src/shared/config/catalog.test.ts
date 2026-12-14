import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SERVICES } from "./salon";
import { CATALOG_FALLBACK, CATALOG_IMAGES, getCatalogImage } from "./catalog";

/**
 * Tests del catálogo de imágenes: el mapeo debe ser coherente con SERVICES
 * y cada imagen referenciada debe existir realmente en public/ (falla si se
 * renombra un archivo sin actualizar catalog.ts).
 */

const PUBLIC_DIR = path.join(process.cwd(), "public");

function publicFileExists(publicPath: string): boolean {
  expect(publicPath.startsWith("/images/catalog/")).toBe(true);
  return existsSync(path.join(PUBLIC_DIR, publicPath.slice(1)));
}

describe("CATALOG_IMAGES", () => {
  it("cada entrada apunta a /images/catalog/ con alt en español no vacío", () => {
    for (const [serviceId, image] of Object.entries(CATALOG_IMAGES)) {
      expect(image.src, serviceId).toMatch(/^\/images\/catalog\/[\w-]+\.(png|jpe?g|webp)$/);
      expect(image.alt.trim().length, serviceId).toBeGreaterThan(5);
    }
  });

  it("los ids del mapeo corresponden a servicios reales", () => {
    const serviceIds = new Set(SERVICES.map((s) => s.id));
    for (const serviceId of Object.keys(CATALOG_IMAGES)) {
      expect(serviceIds.has(serviceId), `id desconocido: ${serviceId}`).toBe(true);
    }
  });

  it("todos los servicios base tienen foto propia", () => {
    for (const service of SERVICES.filter((s) => s.kind === "base")) {
      expect(
        CATALOG_IMAGES[service.id],
        `falta foto para el servicio base ${service.id}`,
      ).toBeDefined();
    }
  });

  it("los archivos referenciados existen en public/", () => {
    for (const [serviceId, image] of Object.entries(CATALOG_IMAGES)) {
      expect(
        publicFileExists(image.src),
        `archivo inexistente para ${serviceId}: ${image.src}`,
      ).toBe(true);
    }
    expect(publicFileExists(CATALOG_FALLBACK.src), "falta fallback.png").toBe(true);
  });
});

describe("getCatalogImage", () => {
  it("devuelve la foto del servicio si existe", () => {
    expect(getCatalogImage("manicura-basica").src).toBe(
      "/images/catalog/manicura-basica.png",
    );
  });

  it("usa el fallback para servicios sin foto (complementos, ids nuevos)", () => {
    expect(getCatalogImage("nail-art-sencillo")).toEqual(CATALOG_FALLBACK);
    expect(getCatalogImage("id-que-no-existe")).toEqual(CATALOG_FALLBACK);
  });
});
