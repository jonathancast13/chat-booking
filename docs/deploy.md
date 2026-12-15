# Despliegue — Destellos Nails (MVP)

> **Estado: ejecutado el 2026-12-15** en `eu-north-1` (cuenta 490721484295).
>
> | Recurso | Valor |
> | --- | --- |
> | Web pública | https://destellos-nails.amplify.app (Amplify Gen 3) |
> | `ApiUrl` | `https://hll2m7qhv9.execute-api.eu-north-1.amazonaws.com` |
> | `UserPoolId` / `UserPoolClientId` | `eu-north-1_BzvuGY4Pa` / `30qigjju0tfa3h232965bp2tin` |
> | `TableName` | `DestellosNailsStack-AppointmentsTable8553CB1E-PDYHWX0VUI6M` |
> | `BedrockModelId` | `eu.anthropic.claude-sonnet-4-6` |
>
> La configuración del salón en `src/shared/config/salon.ts` sigue siendo
> **ficticia** (flag `IS_FICTITIOUS_DEV_CONFIG` en `true`, sin aviso visible en
> la web) y debe sustituirse antes de un uso público real.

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

Notas de cuotas verificadas (2026-12-15):

- Tras enviar el formulario de caso de uso, la cuenta aplica un **límite
  diario de tokens de ramp-up** (`ThrottlingException: Too many tokens per
  day`) que afecta a todos los modelos y **no aparece en Service Quotas**; se
  levanta solo en 24-48 h.
- Las cuotas TPM/RPM por modelo son ajustables pero sus defaults ya son
  altos (6 M tokens/min y 10 K req/min): no procede pedir aumentos.
- El grant IAM de la Lambda debe usar los ARNs de **inference profile sin
  segmento de cuenta** (ver `infra/lib/destellos-nails-stack.ts`); si no,
  `AccessDeniedException`.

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

## 3. Frontend en AWS Amplify (Gen 3, sin Git)

Usado en el despliegue real (el deploy manual de Amplify Hosting clásico solo
sirve artefactos estáticos; Next.js SSR necesita build en Amplify):

```bash
aws amplifygen3 create --name destellos-nails --yes
aws amplifygen3 var set NEXT_PUBLIC_API_BASE_URL <ApiUrl> --app destellos-nails --env production --env preview
aws amplifygen3 var set NEXT_PUBLIC_COGNITO_REGION eu-north-1 --app destellos-nails --env production --env preview
aws amplifygen3 var set NEXT_PUBLIC_COGNITO_USER_POOL_ID <UserPoolId> --app destellos-nails --env production --env preview
aws amplifygen3 var set NEXT_PUBLIC_COGNITO_CLIENT_ID <UserPoolClientId> --app destellos-nails --env production --env preview
aws amplifygen3 deploy --app destellos-nails --env production --yes
```

- La build la define `amplify.jsonc` (adapter `@aws-amplifygen3/adapter-nextjs`,
  salida `.amplify`); `.amplifyignore` limita lo subido a los fuentes.
- **No** definir `NEXT_PUBLIC_DEMO_MODE` en producción.
- Variables **públicas**, no secretos.

### Alternativa: Amplify Hosting clásico con Git

1. Consola Amplify → **Host an app** → conectar el repositorio.
2. Framework **Next.js**, mismas 4 variables públicas en el entorno de build.
3. Nota de compatibilidad: comprobar soporte de Next.js 16
   (App Router + `cacheComponents`); si falla, export estático.

### 3b. CORS (ida y vuelta)

Con el dominio de Amplify en mano (`https://destellos-nails.amplify.app`),
añadirlo a `context.allowedOrigins` en `infra/cdk.json` (junto con
`http://localhost:3000` para desarrollo) y redesplegar:

```bash
npm run synth && cd infra && npx cdk deploy
```

Sin este paso el navegador bloquea las llamadas del frontend a la API
(`OPTIONS` debe devolver `access-control-allow-origin` con el dominio).

## 4. Verificación posterior al despliegue (hecha el 2026-12-15)

1. ✅ Landing `/` carga sin aviso de configuración ficticia; `/chat` y
   `/panel` responden 200.
2. ✅ CORS: `OPTIONS` desde `https://destellos-nails.amplify.app` devuelve
   `access-control-allow-origin` correcto.
3. ✅ Panel API con JWT de Cognito: `GET /appointments` y `GET /metrics` 200;
   sin token → 401.
4. ✅ Reserva: `POST /appointments` → 201 `confirmed` **solo tras guardarse**;
   doble reserva en el mismo hueco → 409 `slot_unavailable` con
   `confirmed: false`; reintento con la misma `idempotencyKey` → 200 con la
   misma cita (replay).
5. ✅ Panel CRUD: `PATCH` (mover) 200, `DELETE` (cancelar) 200,
   `PUT /attendance` en cita futura → 400 `not_past`.
6. ✅ CloudWatch: logs sin nombres/teléfonos (`pii: "none"`), métricas
   `DestellosNails` visibles.
7. ⏳ Chat con Bedrock: el IAM ya permite la invocación (fix `52371e5`,
   `SimulatePrincipalPolicy: allowed`), pero la cuenta tiene el **límite
   diario de tokens de ramp-up** de Bedrock para cuentas nuevas (`Too many
   tokens per day`, nivel cuenta — afecta también a otros modelos y no aparece
   en Service Quotas). Se levanta solo en 24-48 h desde el formulario de caso
   de uso de Anthropic. Ante eso el chat responde 503 `chat_unavailable` con
   `confirmed: false` y sugiere llamar al salón. Verificación E2E del chat
   pendiente de que el límite se levante.

## 5. Limpieza / costos

- Recursos de piloto: DynamoDB (PAY_PER_REQUEST), Lambda (2 funciones,
  mínima memoria), API Gateway HTTP (pagos por request), Cognito (gratis en
  este tamaño), CloudWatch logs (30 días), Bedrock (por uso).
- Para eliminar todo: `cd infra && npx cdk destroy --all`.
  La tabla usa `RemovalPolicy.DESTROY` (entorno de piloto).

## 6. Fuera de alcance (no implementado a propósito)

WhatsApp/Meta Cloud API, Google Calendar, Twilio, pagos, mensajería externa:
el MVP usa solo la agenda compartida chat ↔ panel en DynamoDB.
