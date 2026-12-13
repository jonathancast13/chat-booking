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
  app/        # páginas Next.js (landing, /chat, /panel)
  components/ # UI del chat y del panel privado
  domain/     # motor de agenda (slots, solapes) — sin dependencias AWS
  lib/        # cliente de la API y autenticación Cognito (frontend)
  shared/     # tipos, esquemas Zod y configuración ficticia del salón
lambda/       # funciones Lambda (chat con Bedrock, API del panel)
infra/        # app de CDK (tablas, API GW, Lambdas, Cognito, IAM, logs)
docs/         # decisions.md · metrics.md · deploy.md
```

## Desarrollo local

```bash
npm install
cp .env.example .env.local   # revisar valores; sin credenciales reales
npm run dev                  # http://localhost:3000
npm test                     # vitest (dominio, transacciones, tools, métricas)
npm run lint && npm run typecheck && npm run build
npm run synth                # revisa la plantilla CDK sin desplegar
```

Sin `.env.local` y sin recursos desplegados, el chat y el panel muestran
mensajes de "configuración pendiente": es el comportamiento esperado.

## Documentación

- `docs/decisions.md` — decisiones técnicas (IaC, concurrencia, Bedrock↔datos).
- `docs/metrics.md` — métricas del piloto (endpoint `/metrics` + CloudWatch).
- `docs/deploy.md` — pasos de despliegue (CDK, Cognito manual, Amplify).

## Estado por etapas

- [x] Etapa 1: base del proyecto (Next.js + tipos + esquemas + config ficticia)
- [x] Etapa 2: motor de agenda y tests
- [x] Etapa 3: infraestructura CDK (synth local, sin despliegue)
- [x] Etapa 4: API del panel (CRUD + asistencia)
- [x] Etapa 5: chat con Bedrock y herramientas de reserva
- [x] Etapa 6: UI del chat y del panel
- [x] Etapa 7: métricas del piloto
- [x] Etapa 8: verificación final y documentación de despliegue

No se ha desplegado nada en AWS ni se han creado recursos ni costos.
