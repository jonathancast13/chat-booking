# Destellos Nails — MVP

Landing page en español con **chatbot de IA (Amazon Bedrock)** para solicitar
citas 24/7 y **panel privado** para que la dueña gestione la agenda. Chat y
panel comparten la **misma agenda en Amazon DynamoDB** (única fuente de verdad
de disponibilidad en el MVP).

> **Datos ficticios:** la configuración del salón en
> `src/shared/config/salon.ts` (nombre, dirección, teléfono, horarios,
> servicios y política de cambios) es **ficticia y solo para desarrollo
> local**. No presentarla como real en producción.

## Stack

- Frontend: **Next.js 16 (App Router) + TypeScript + Tailwind**
- Hosting: **AWS Amplify Hosting**
- API: **Amazon API Gateway**
- Lógica de negocio: **AWS Lambda**
- IA: **Amazon Bedrock Converse API** con herramientas controladas
- Datos/agenda: **Amazon DynamoDB**
- Auth de la dueña: **Amazon Cognito**
- Logs y métricas: **Amazon CloudWatch**
- IaC: **AWS CDK (TypeScript)** — ver `docs/decisions.md`

## Estructura

```
src/
  app/        # páginas Next.js (landing, /chat, /panel) + espejos /api/**
  components/ # UI del chat, del panel y marca (brand/)
  demo/       # store en memoria y chat de reglas del modo demo
  domain/     # motor de agenda (slots, solapes) — sin dependencias AWS
  lib/        # cliente de la API y autenticación Cognito (frontend)
  shared/     # tipos, esquemas Zod, catálogo de fotos y config del salón
lambda/       # funciones Lambda (chat con Bedrock, API del panel)
infra/        # app de CDK (tablas, API GW, Lambdas, Cognito, IAM, logs)
docs/         # decisions.md · metrics.md · deploy.md
public/images/catalog/  # fotos reales del salón (jpg comprimido)
```

## Desarrollo local (modo demo, sin AWS)

```bash
npm install
cp .env.demo.local .env.local   # NEXT_PUBLIC_DEMO_MODE=true (gitignored)
npm run dev                     # http://localhost:3000
```

Con el modo demo la app consume sus propias rutas `/api/**` (store en memoria +
chat de reglas), omite el login de Cognito en `/panel` y **no llama a API
Gateway, Lambda, DynamoDB ni Bedrock**: cero recursos, cero credenciales, cero
costes. Los datos de la agenda se pierden al reiniciar el servidor.

> **Importante:** Next.js solo carga `.env.local`. `.env.demo.local` es un
> ejemplo documental commitado; cópialo a `.env.local` para usarlo.

Sin modo demo y sin `NEXT_PUBLIC_API_BASE_URL`, el chat y el panel muestran
mensajes de «configuración pendiente»: es el comportamiento esperado.

## Verificación (batería completa antes de cada commit)

```bash
npm test              # vitest: 139 tests, 14 archivos (src/** y lambda/**)
npm run lint          # eslint .
npm run typecheck     # tsc --noEmit (src/ AND lambda/)
npm run build         # next build
npm run synth         # cdk synth (needs infra/node_modules)
npm run infra:typecheck
```

Un solo fichero: `npx vitest run src/demo/store.test.ts`.

## Documentación

- `docs/decisions.md` — decisiones técnicas (IaC, concurrencia, Bedrock↔datos).
- `docs/metrics.md` — métricas del piloto (endpoint `/metrics` + CloudWatch).
- `docs/deploy.md` — flujo completo de despliegue (CDK, Cognito, Amplify, CORS).

## Estado por etapas

- [x] Etapa 1: base del proyecto (Next.js + tipos + esquemas + config ficticia)
- [x] Etapa 2: motor de agenda y tests
- [x] Etapa 3: infraestructura CDK (synth local, sin desplegar)
- [x] Etapa 4: API del panel (CRUD + asistencia)
- [x] Etapa 5: chat con Bedrock y herramientas de reserva
- [x] Etapa 6: UI del chat y del panel
- [x] Etapa 7: métricas del piloto
- [x] Etapa 8: verificación final y documentación de despliegue
- [x] Piloto Fase 0–5: modo demo, calendario mensual del panel, catálogo de
      fotos reales, identidad visual «Lustre Silencioso»

**Despliegue:** ejecutado el 2026-12-15 en `eu-north-1` — ver `docs/deploy.md`.

- **Web pública:** https://destellos-nails.amplify.app (Amplify Gen 3, `aws amplifygen3 deploy`)
- **API:** `https://hll2m7qhv9.execute-api.eu-north-1.amazonaws.com` (API Gateway HTTP)
- **Modelo Bedrock:** `eu.anthropic.claude-sonnet-4-6` (inference profile EU)
- **Panel:** https://destellos-nails.amplify.app/panel (usuario Cognito de la dueña)
