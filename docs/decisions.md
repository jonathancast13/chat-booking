# Decisiones técnicas — Destellos Nails (MVP)

## IaC: AWS CDK en TypeScript

Elegido para este proyecto pequeño porque:

- Un solo idioma (TypeScript) en frontend, Lambdas e infraestructura → tipos
  compartidos y menos fricción en un repo único.
- Constructores tipados para API Gateway, Lambda, DynamoDB, Cognito y Bedrock
  con políticas IAM mínimas explícitas.
- Revisión local con `cdk synth` / `cdk diff` **sin desplegar ni crear costos**.

Alternativas descartadas: SAM (más ligero, pero YAML y fuera del stack TS),
Terraform (nuevo lenguaje/ecosistema para un MVP pequeño), Amplify Gen 2
(menos adecuado para el desglose explícito API GW → Lambda aprobado).

## Concurrencia y anti-duplicados (DynamoDB)

- Rejilla de **10 minutos** (= margen entre citas). Los inicios válidos caen en
  múltiplos de 10 min dentro del horario de apertura.
- Cada reserva **reclama atómicamente** los slots
  `[inicio, inicio + duración + margen)` mediante `TransactWriteItems` con
  `attribute_not_exists` en cada slot, **junto con el ítem de la cita** en la
  misma transacción. Dos solicitudes solapadas → una falla con
  `ConditionalCheckFailedException` → respuesta "no disponible".
- Los slots **no se pre-generan**: se crean condicionalmente en la transacción
  (evita carreras de inicialización de día).

**Limitaciones del modelo (a documentar y aceptar en el MVP):**

1. Granularidad fija de 10 min: una cita no puede empezar a las 10:05.
2. Transacción limitada a 100 ítems (aquí ~13 slots como máximo: sin problema).
3. Escritura adicional de WCU por slot reclamado (aceptable con facturación
   bajo demanda en un salón pequeño).
4. La ventana de idempotencia de `TransactWriteItems` (`ClientRequestToken`)
   es corta (~10 min); se refuerza con un ítem de idempotencia por operación
   para reintentos posteriores.
5. Sin bloqueo de día completo: la serialización es solo sobre los slots
   solapados, lo que permite concurrencia entre huecos distintos.

## Separación Bedrock ↔ datos

- Bedrock **solo interpreta** el mensaje y solicita herramientas (`toolUse`).
- El **ejecutor de herramientas** (servicios, disponibilidad, crear, modificar,
  cancelar) es el único camino de código con acceso a DynamoDB, con validación
  Zod e IAM limitado a acciones y tabla concretas.
- Bedrock nunca recibe credenciales; nunca escribe directamente en la agenda
  ni puede inventar disponibilidad.
- No se confirma ninguna cita antes de guardarla; si la comprobación o el
  guardado fallan, se informa explícitamente como **no confirmada**.

## Panel y autenticación

- Rutas del panel protegidas con **JWT authorizer de Cognito en API Gateway**
  (autorización en el servidor). El navegador nunca accede a DynamoDB.
- Cada acción del panel se revalida en el servidor antes de escribir.
- Login en el navegador con `amazon-cognito-identity-js` **fijado a la línea
  v6** (API clásica `CognitoUserPool`/`CognitoUser` con SRP); la v10 reescribió
  la API completa. Solo se usan valores públicos del pool/cliente en el
  frontend; sin auto-signup (alta manual de la dueña, ver `docs/deploy.md`).

## Logs y datos personales

- Métricas vía formato EMF (Embedded Metric Format) y consultas CloudWatch
  Logs Insights.
- **Nunca** se registran nombres ni teléfonos: solo IDs opacos, contadores,
  códigos de error y métricas agregadas.
