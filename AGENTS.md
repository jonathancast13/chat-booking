<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Commands

Verification battery (run ALL before committing; all must pass):

```bash
npm test              # vitest: 207 tests, 18 files (src/** and lambda/**)
npm run lint          # eslint .
npm run typecheck     # tsc --noEmit — type-checks src/ AND lambda/ (root tsconfig)
npm run build         # next build
npm run synth         # cdk synth via `npm --prefix infra` (needs infra/node_modules: npm --prefix infra install first)
npm run infra:typecheck
```

Single test file: `npx vitest run src/demo/store.test.ts` (or `npm test -- <path>`).

## Deployment route (when asked to ship)

- Full flow lives in `docs/deploy.md`: CDK (`cd infra && npx cdk bootstrap` → `npx cdk deploy`) → manual Cognito user (`admin-create-user`) → frontend on **Amplify Gen 3** (`aws amplifygen3 deploy`, `amplify.jsonc` + `@aws-amplifygen3/adapter-nextjs`; classic Amplify Hosting manual deploys only serve static artifacts) → add the Amplify domain to `allowedOrigins` in `infra/cdk.json` and redeploy → E2E checks.
- Ask for explicit confirmation before `cdk deploy` (it creates billable resources) and before `cdk destroy`.
- Target region **`eu-north-1`** (the account's Bedrock console project is bound there; `eu-west-1` is blocked in the console). Bedrock model: **`eu.anthropic.claude-sonnet-4-6`** (`context.bedrockModelId` in `infra/cdk.json`) — an **inference profile ID**: the bare model ID (`anthropic.claude-sonnet-4-6`) rejects on-demand throughput with `ValidationException`, and the original `claude-sonnet-4-20250514-v1:0` reached end of life (`ResourceNotFoundException`).
- Anthropic models need the **use-case form** submitted once in Bedrock → *Model access* (console, free, `eu-north-1`); without it every invoke fails with `ResourceNotFoundException: Model use case details have not been submitted`. Takes ~15 min to propagate.
- After the form, the account gets a **daily token ramp-up limit** (`ThrottlingException: Too many tokens per day`) that hits every model, is **not** in Service Quotas (TPM/RPM defaults are already high: 6M tokens/min, 10K req/min) and clears itself in 24-48h. Meanwhile the chat falls back to the **rule-based basic mode** (`lambda/src/chat/fallback.ts`, same validated booking core, flow state in the `CHAT#/FLOW` item) and the UI shows a discreet "modo básico" note.
- Bedrock invoke grant must use **inference-profile ARNs without an account segment** (`arn:aws:bedrock:*::inference-profile/eu.anthropic.*`) plus `foundation-model/anthropic.*` — with an account segment or a profile ID under `foundation-model/` the Lambda gets `AccessDeniedException`.
- Amplify build env vars (public): `NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_COGNITO_REGION`, `NEXT_PUBLIC_COGNITO_USER_POOL_ID`, `NEXT_PUBLIC_COGNITO_CLIENT_ID`. Never set `NEXT_PUBLIC_DEMO_MODE` in production.
- Next.js loads **only `.env.local`** (gitignored). `.env.demo.local` is the committed example; copy it to `.env.local` for the demo.

## Demo mode (local review, no AWS)

- `.env.local` (gitignored) is a copy of the committed `.env.demo.local` with `NEXT_PUBLIC_DEMO_MODE=true`. **Next.js does not load `.env.demo.local`** — only `.env.local`. The demo works with zero AWS resources, credentials or costs.
- With demo mode on, `src/lib/api.ts` targets the app's own `/api/**` routes (mirrors of the real API Gateway contract, backed by `src/demo/store.ts` in memory). Without it, those routes return 503 `demo_disabled` and the client needs `NEXT_PUBLIC_API_BASE_URL`.
- `/panel` skips Cognito and uses a fake token; the server-side JWT check lives in API Gateway, not in these routes.
- Demo data lives in `globalThis` singletons (`src/demo/store.ts`, flows/history in `src/demo/chat.ts`) to survive per-route module isolation — **a dev-server restart wipes the agenda** (expected).

## Architecture facts that are not obvious

- Frontend visual system: the light «Atención que se siente» design (ported from the Lovable project "Screenshot, Precisely") lives in `src/app/globals.css` (`@theme` OKLCH tokens + `@layer components` classes like `.btn`, `.hero`, `.service-row`, `.dashboard-*`). Fonts are local OFL files (`DM Sans`, `Cormorant Garamond`, `Geist Mono`) wired through `next/font/local` in `src/app/typography.ts`. Icons are hand-drawn SVGs in `src/components/icons.tsx` — no lucide/shadcn/framer. Images only from `public/images/catalog/` (`next/image` without `priority`, deprecated in Next 16: use `loading="eager"` + `fetchPriority`).

- Path alias `@/*` → `src/*` is shared by the Next app **and** `lambda/**` (lambda has no tsconfig of its own; esbuild resolves the root tsconfig paths). Cross-cutting code lives in `src/shared` and `src/domain`; `src/domain` is pure (no AWS imports) and reused by both the Lambdas and the demo store.
- Chat contract is `{conversationId, message}` → `{conversationId, reply, mode, quickReplies?}`: the **history lives on the server** (`CHAT#<id>` items, max 30 messages, 30-day TTL). The client never sends message history. `quickReplies` (optional, additive) are the tappable options of the turn: `label` is what the user sees (and what is shown in their bubble), `message` is what is sent. They are built deterministically (`src/domain/chat-options.ts`): from the flow step in basic mode and from the last executed tool in AI mode — never from model text. The system prompt is built per request with the current date (`buildSystemPrompt(now)`), and `find_appointments` lets the AI locate, cancel and modify appointments by phone.
- The panel loads a whole month (`from`/`to`) and filters the selected day in the client; the calendar logic is pure and node-testable in `src/components/panel/calendar.ts` (no DOM, no React). Cancelled appointments are excluded from the calendar and the day list, leaving their space reserved.
- `cacheComponents: true` (next.config.ts): route segment configs `dynamic`/`revalidate`/`fetchCache` **error out**. GET route handlers must call `await connection()` from `next/server` to run per request; POST/PUT/PATCH/DELETE are always dynamic.
- `amazon-cognito-identity-js` is pinned to **v6** — v10 removed the `CognitoUserPool` API used in `src/lib/auth.ts`.

## Invariants (do not weaken)

- Nothing is ever reported as confirmed unless it was saved: every booking failure responds `confirmed: false`.
- No double-booking: slots are claimed atomically (DynamoDB transactions; `attribute_not_exists`). The demo store mirrors the same rules.
- Bedrock never writes DynamoDB — tools run validated backend code only.
- Attendance only for past appointments; never log names or phones (logs carry ids/codes only).
- Tests must not hardcode calendar dates: use the `futureOpenDate()`-style helpers (they exist in `src/demo/*.test.ts`) so tests pass on any run date.
- `src/shared/config/salon.ts` is **fictitious dev config** (marked in-file); never present it as real data.

## Environment notes

- Windows/PowerShell: passing JSON inline to `curl.exe -d '{...}'` gets mangled — write the body to a file and use `-d "@file"` (UTF-8 without BOM for non-ASCII).
- `docs/` and the README describe the pre-demo contract in places; trust the code and this file over prose.
