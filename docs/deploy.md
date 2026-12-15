# Despliegue — Destellos Nails (MVP)

> **Estado**: este documento es el flujo oficial de despliegue. La
> configuración del salón en `src/shared/config/salon.ts` es **ficticia** y
> debe sustituirse antes de un uso público real (la landing ya no muestra un
> aviso visible; el flag `IS_FICTITIOUS_DEV_CONFIG` sigue en `true` en el
> código).

## 0. Requisitos previos

- Cuenta AWS con acceso de despliegue (CLI configurada con credenciales).
- **Región objetivo: `eu-north-1` (Europa/Estocko)** — la consola de Bedrock
  de la cuenta tiene su proyecto asignado a esta región; `eu-west-1` está
  bloqueado en consola (la API por CLI funciona, pero habilitar el modelo no).
- Node.js 22+ (ver `.nvmrc`) y `npm install` en la raíz y en `infra/`.
- Python no es necesario (CDK usa `npx tsx`).
- **Model access** habilitado en Bedrock para `eu.anthropic.claude-sonnet-4-6`
  (consola → Bedrock → Model access → rellenar el formulario de caso de uso de
  Anthropic; es gratis y tarda ~15 min en propagarse). Se usa el **inference
  profile** `eu.anthropic.claude-sonnet-4-6` (mantén datos en la UE): el ID de
  modelo base `anthropic.claude-sonnet-4-6` rechaza on-demand throughput, y
  `anthropic.claude-sonnet-4-20250514-v1:0` está retirado (end of life).

## 1. Infraestructura con CDK

```bash
npm run synth          # revisar infra/cdk.out (sin desplegar)
npm run infra:typecheck
cd infra && npx cdk bootstrap   # una vez por cuenta/región
cd infra && npx cdk deploy      # crea los recursos
```

Salidas relevantes del stack (`DestellosNailsStack`):

| Salida | Uso |
| --- | --- |
| `ApiUrl` | `NEXT_PUBLIC_API_BASE_URL` del frontend |
| `TableName` | tabla DynamoDB de la agenda |
| `UserPoolId` / `UserPoolClientId` | variables públicas de Cognito del panel |
| `BedrockModelId` | modelo que usa el chat |

El stack incluye: DynamoDB (tabla única + GSI1), API Gateway HTTP (rutas
públicas y rutas del panel con JWT de Cognito), Lambdas `chat` y `api`,
Cognito (sin auto-signup), logs con retención de 30 días e IAM mínimo.

### Modelo de Bedrock

Comprobar que el modelo de `infra/cdk.json` (`context.bedrockModelId`) está
habilitado y con acceso en la región (`eu-north-1`). Si se cambia, volver a
desplegar. Cada invocación tiene coste según el modelo elegido. Verificar el
acceso antes de conectar el frontend:

```bash
aws bedrock list-foundation-models --region eu-north-1 --by-provider Anthropic \
  --query "modelSummaries[].modelId"
```

## 2. Usuario de la dueña en Cognito (alta manual)

El pool **no permite auto-signup**. Crear el usuario desde la consola o CLI:

```bash
aws cognito-idp admin-create-user \
  --user-pool-id <UserPoolId> \
  --username "duena@ejemplo.com" \
  --temporary-password "Temporal#2026" \
  --user-attributes Name=email,Value=duena@ejemplo.com Name=email_verified,Value=true
```

- Primera sesión: el formulario pedirá cambio de contraseña (mínimo 12
  caracteres, mayúscula, minúscula y dígito).
- MFA: se ha configurado **TOTP opcional** (aplicación autenticadora), sin
  SMS. Activarlo desde el panel de Cognito o `admin-set-user-mfapreference`.
- No hay OAuth/SMS: el panel usa flujo SRP con JWT validado en API Gateway.

## 3. Frontend en AWS Amplify Hosting

1. Consola Amplify → **Host an app** → conectar el repositorio (o `amplify
   init` + `amplify add hosting` con el build de Next.js).
2. Configuración de build:
   - Framework: **Next.js** (Amplify detecta el proyecto; si no, comando de
     build manual `npm run build`, salida `/.next`).
   - Variables de entorno (públicas, no secretos):
     - `NEXT_PUBLIC_API_BASE_URL=<ApiUrl>`
     - `NEXT_PUBLIC_COGNITO_REGION=eu-north-1`
     - `NEXT_PUBLIC_COGNITO_USER_POOL_ID=<UserPoolId>`
     - `NEXT_PUBLIC_COGNITO_CLIENT_ID=<UserPoolClientId>`
   - **No** definir `NEXT_PUBLIC_DEMO_MODE` en producción.
3. Tras el primer despliegue, añadir el **dominio de Amplify** (`dxxxxx.amplifyapp.com`)
   a los orígenes CORS de la API: actualizar `context.allowedOrigins` en
   `infra/cdk.json` (incluye `http://localhost:3000` para desarrollo) y
   redesplegar el stack. Sin este paso el frontend no puede llamar a la API.
4. Nota de compatibilidad: comprobar que Amplify Hosting soporta Next.js 16
   (App Router + `cacheComponents`). Si el build falla, plan B: Amplify Gen 3
   o export estático.

## 4. Verificación posterior al despliegue

1. Landing `/` carga y no muestra ningún aviso de configuración ficticia.
2. `/chat`: conversación en español, consulta de servicios y disponibilidad,
   reserva que devuelve "confirmada" **solo tras guardarse**; provocar un
   conflicto (dos reservas al mismo hueco) y verificar "no disponible".
3. `/panel`: login con el usuario creado, ver la misma agenda que creó el
   chat, crear/modificar/cancelar una cita, marcar asistencia en una cita
   pasada (no debe permitirse en futuras).
4. CloudWatch: logs sin nombres/teléfonos (`pii: "none"`), métricas
   `DestellosNails` visibles; consultar tasas según `docs/metrics.md`.
5. `GET /metrics` del panel devuelve agregados coherentes con la agenda.

## 5. Limpieza / costos

- Recursos de piloto: DynamoDB (PAY_PER_REQUEST), Lambda (2 funciones,
  mínima memoria), API Gateway HTTP (pagos por request), Cognito (gratis en
  este tamaño), CloudWatch logs (30 días), Bedrock (por uso).
- Para eliminar todo: `cd infra && npx cdk destroy --all`.
  La tabla usa `RemovalPolicy.DESTROY` (entorno de piloto).

## 6. Fuera de alcance (no implementado a propósito)

WhatsApp/Meta Cloud API, Google Calendar, Twilio, pagos, mensajería externa:
el MVP usa solo la agenda compartida chat ↔ panel en DynamoDB.
