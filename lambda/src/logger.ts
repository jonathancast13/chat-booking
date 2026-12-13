/**
 * Registro estructurado sin datos personales (regla del MVP).
 *
 * - `log()` emite JSON con campos blancos: nunca nombres ni teléfonos.
 * - `metric()` emite el formato EMF de CloudWatch para métricas del piloto.
 */

const NAMESPACE = "DestellosNails";

type Fields = Record<string, string | number | boolean | undefined>;

const LEVEL_METHODS = { INFO: "info", WARN: "warn", ERROR: "error" } as const;

function emit(level: keyof typeof LEVEL_METHODS, message: string, fields: Fields) {
  const clean = Object.fromEntries(
    Object.entries(fields).filter(([, v]) => v !== undefined),
  );
  console[LEVEL_METHODS[level]](
    JSON.stringify({
      level,
      message,
      ...clean,
      // Marca explícita de que no se registran datos personales.
      pii: "none",
    }),
  );
}

export function logInfo(message: string, fields: Fields = {}) {
  emit("INFO", message, fields);
}

export function logWarn(message: string, fields: Fields = {}) {
  emit("WARN", message, fields);
}

export function logError(message: string, fields: Fields = {}) {
  emit("ERROR", message, fields);
}

/**
 * Métrica EMF (se agregan automáticamente en CloudWatch).
 * Dimensiones por operación y resultado; sin datos personales.
 */
export function metric(
  name: string,
  value: number,
  dimensions: Record<string, string>,
  unit: "Count" | "Milliseconds" = "Count",
) {
  const dimensionKeys = Object.keys(dimensions);
  console.log(
    JSON.stringify({
      _aws: {
        Timestamp: Date.now(),
        CloudWatchMetrics: [
          {
            Namespace: NAMESPACE,
            Dimensions: [dimensionKeys],
            Metrics: [{ Name: name, Unit: unit }],
          },
        ],
      },
      ...dimensions,
      [name]: value,
    }),
  );
}
