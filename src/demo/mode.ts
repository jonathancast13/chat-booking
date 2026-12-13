/**
 * Modo demo local.
 *
 * Cuando NEXT_PUBLIC_DEMO_MODE=true, la app consume sus propias rutas
 * /api/** (espejo del contrato real) con un store en memoria y un chat de
 * reglas en español, sin AWS, sin costes y sin credenciales. La API real
 * (API Gateway + Lambda + DynamoDB) no se ve afectada: este modo solo
 * existe para revisar el MVP en local.
 */

export function isDemoMode(): boolean {
  return process.env.NEXT_PUBLIC_DEMO_MODE === "true";
}

/** Respuesta para cuando se llama a una ruta demo con el modo desactivado. */
export function demoDisabledPayload(): { status: number; payload: unknown } {
  return {
    status: 503,
    payload: {
      error: "demo_disabled",
      message:
        "El modo demo está desactivado. Define NEXT_PUBLIC_DEMO_MODE=true (ver .env.demo.local) o apunta NEXT_PUBLIC_API_BASE_URL a la API desplegada.",
    },
  };
}
