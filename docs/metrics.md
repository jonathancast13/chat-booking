# Métricas del piloto — Destellos Nails

Dos fuentes complementarias, ambas **sin datos personales** (nunca se registran
nombres ni teléfonos; solo IDs opacos, códigos y contadores):

1. **`GET /metrics?days=N`** (panel, JWT de Cognito): agregados de la agenda
   leídos de DynamoDB. Máximo 31 días por consulta.
2. **CloudWatch** (métricas EMF + logs estructurados de las Lambdas): interacción
   del chat, errores y conflictos.

---

## 1. Endpoint `GET /metrics` (solo dueña)

```jsonc
{
  "windowDays": 30,
  "from": "2026-11-16",
  "to": "2026-12-15",
  "totals": { "appointments": 42, "confirmed": 38, "cancelled": 4, "modified": 6 },
  "byService": { "manicura-basica": 20, "extension-unas": 7 },
  "bySource": { "chat": 31, "manual": 11 },
  "byMonth": { "2026-11": 18, "2026-12": 24 },
  "attendance": {
    "sampleSize": 21,          // citas confirmadas YA terminadas en la ventana
    "attended": 18,
    "noShow": 2,
    "pending": 1,
    "attendedRate": 0.8571,
    "noShowRate": 0.0952,
    "excludesFutureAppointments": true
  },
  "pendingPastAttendance": 1
}
```

Reglas:

- **Las citas futuras se excluyen** de la muestra de asistencia; si la muestra
  es 0, las tasas son `null` (nunca 0 % engañoso). Junto a cada tasa se
  informa `sampleSize` para interpretarla con el tamaño de la muestra.
- `modified` es un **proxy**: `updatedAt` separado de `createdAt` > 1 s.
  (No distingue entre modificación de hora/servicio y reintentos.)
- **Limitación**: solo agrega lo que está en la tabla; las métricas de
  conversación del chat salen de CloudWatch (abajo).

---

## 2. CloudWatch: métricas EMF del piloto

Namespace: **`DestellosNails`** (formato EMF: se agregan automáticamente).

| Métrica | Dimensiones | Qué mide |
| --- | --- | --- |
| `ChatRequests` | `operation`, `result` (`ok`, `validation_error`, `unavailable`, `max_rounds`) | Inicio/éxito de conversación y fallos de Bedrock |
| `ToolExecutions` | `tool`, `result` (`ok`, `confirmed`, `replay`, `validation_error`, `internal_error`, `unknown_tool` o código de fallo) | Uso y resultado de cada herramienta |
| `Operations` | `operation`, `result` (incluye `conflict`, `slot_unavailable`, `storage_error`, `replay`) | Operaciones de agenda y sus fallos |
| `AvailabilityQueries` / `AvailabilityErrors` | `operation`, `kind` | Consultas de elegibilidad y sus errores |
| `ServicesQueries`, `MetricsQueries` | `operation` | Uso de endpoints públicos/panel |

### Tasas del piloto

| Métrica | Cálculo |
| --- | --- |
| **Elegibilidad** | huecos devueltos ≥ 1 / consultas de disponibilidad → Logs Insights sobre `consulta_disponibilidad` (campo `slots`) |
| **Inicio de conversación** | `ChatRequests` con `result=ok` |
| **Finalización (confirmación)** | `ToolExecutions` `tool=create_reservation` `result=confirmed` ÷ intentos (`ok+confirmed+replay+cualquier error`) |
| **Errores** | `ChatRequests` `unavailable`/`max_rounds` + `ToolExecutions` con `result` de error |
| **Conflictos** | `Operations` `result=conflict` (revalidación perdida) y `slot_unavailable` (carrera de reserva) |
| **Citas por servicio/periodo/origen** | `GET /metrics` (`byService`, `byMonth`, `bySource`) |
| **Cancelaciones / modificaciones** | `GET /metrics` (`totals.cancelled`, `totals.modified`) |
| **Asistencia (solo pasadas)** | `GET /metrics` (`attendance.*` con `sampleSize`) |
| **Asistencia pendiente pasada** | `GET /metrics` (`pendingPastAttendance`) |

---

## 3. Consultas de ejemplo (CloudWatch Logs Insights)

Los logs son JSON de una línea con `pii: "none"`; las rutas llevan `:id`
normalizado (nunca el valor real).

**Confirmaciones vs fallos de reserva (7 días):**

```
fields @timestamp, message
| filter message like /"message":"(cita_creada|tool_ejecutada)"/
| stats count(*) by message
```

**Errores de herramientas por código:**

```
fields @timestamp, message
| filter message like /"tool_error_interno"|"result":"validation_error"/
| parse message /"tool":"(?<tool>[^"]+)"/
| stats count(*) by tool
```

**Disponibilidad sin huecos (elegibilidad):**

```
fields @timestamp, message
| filter message = "consulta_disponibilidad"
| parse message /"slots":(?<slots>\d+)/
| stats total = count(*), sin_huecos = countIf(slots = 0)
```

**Conflictos y carreras:**

```
fields @timestamp, message
| filter message like /"result":"(conflict|slot_unavailable)"/
| stats count(*) by message
```

---

## 4. Limitaciones conocidas (aceptadas en el MVP)

- La ventana de `GET /metrics` es ≤ 31 días por consulta (una Query de GSI1
  por día); no hay agregado histórico persistido.
- `modified` es un proxy (ver arriba); una cuenta real exigiría un historial
  de cambios.
- Las métricas de CloudWatch se consultan **manualmente** desde la consola
  (no se ha añadido `logs:StartQuery` a las Lambdas para mantener el IAM
  mínimo).
- Muestras pequeñas: siempre informar `sampleSize` junto a cualquier tasa de
  asistencia.
