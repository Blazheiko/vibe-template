# backend

High-performance HTTP/WebSocket server on uWebSockets.js with Drizzle ORM and schema-based validation via ArkType adapters.

## Quick Start

```bash
# from monorepo root
pnpm install
pnpm build:shared
pnpm dev:backend

# or from this package
pnpm dev
```

## Local Development Setup

The backend requires a configured `.env` file and a reachable **PostgreSQL**
database before it can start successfully. The support module keeps embeddings in
a `vector(1536)` column, so its migration installs **pgvector** (`CREATE EXTENSION
vector`): the server needs the extension, which the image in `POSTGRES_IMAGE`
(`pgvector/pgvector:1.0.0-pg16-trixie`) has; see
[Database → pgvector](https://blazheiko.github.io/vibe-template/backend/database#pgvector).
**Redis** is required for session
storage, WebSocket coordination, and presence-related flows. S3-compatible
storage, SMTP, Sentry, push notifications, and AI providers are optional
integrations unless the feature you are testing depends on them.

**1. Create the backend environment file** (from the repository root; an existing `.env` is kept):

```bash
make env   # or: node scripts/env-init.mjs — copies .env.example, fills APP_KEY, MFA keys, demo accounts
```

**2. The values a local run uses** (`make env` has already written them to `packages/backend/.env`):

```dotenv
APP_KEY=replace-with-a-local-secret-at-least-32-characters
APP_ENV=local
APP_URL=http://localhost:3000
FRONTEND_URL=http://localhost:5173
PORT=3000
HOST=0.0.0.0

# PostgreSQL (runtime, db:create and drizzle-kit share these defaults)
DB_CONNECTION=pg
PGSQL_HOST=127.0.0.1
PGSQL_PORT=5432
PGSQL_USER=postgres
PGSQL_PASSWORD=
PGSQL_DB_NAME=vibe_template

# Redis (defaults shown; override for a non-local instance)
REDIS_HOST=127.0.0.1
REDIS_PORT=6379
REDIS_PASSWORD=
REDIS_PREFIX=uwebsocket:
```

**3. Create and migrate the database** (run from the repository root):

```bash
pnpm --filter backend db:create
pnpm --filter backend db:migrate
```

**4. Start the backend:**

```bash
pnpm dev:backend
```

## Environment Variables

`.env.example` (local run) and `.env.optional.example` (everything else) are the
operational reference. The table below groups variables by
when they are usually needed. Variable names match what the runtime config reads
in `src/config/*`.

| Area          | Required for local boot | Variables                                                                                                                                                        |
| ------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App           | Yes                     | `APP_KEY`, `APP_ENV`, `APP_URL`, `FRONTEND_URL`, `PORT`, `HOST`                                                                                                  |
| Database      | Yes                     | `DB_CONNECTION`, `PGSQL_HOST`, `PGSQL_PORT`, `PGSQL_USER`, `PGSQL_PASSWORD`, `PGSQL_DB_NAME`                                                                     |
| Redis         | Usually yes             | `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`, `REDIS_PREFIX`                                                                                                     |
| Request body  | Optional (has defaults) | `APP_MAX_BODY_SIZE`, `APP_MAX_JSON_BODY_SIZE`, `APP_MAX_MULTIPART_BODY_SIZE`, `APP_MAX_OCTET_BODY_SIZE`                                                          |
| Routing/CDN   | Optional                | `API_PATH_PREFIX`, `APP_UNIX_PATH`, `CDN_URL`, `SERVE_STATIC`, `DOC_PAGE`, `DOMAIN`                                                                              |
| Security      | Production              | `APP_IS_PRODUCTION`, `CORS_ALLOWED_ORIGINS`, `CSRF_ENFORCE`, `CSRF_ALLOWED_ORIGINS`, `CSP_*`, `SESSION_COOKIE_HOST_PREFIX`, `TRUST_PROXY`, `TRUSTED_PROXY_CIDRS` |
| Storage (S3)  | Feature-dependent       | `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`                                                                              |
| Mail (SMTP)   | Feature-dependent       | `SMTP_ENABLED`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM_EMAIL`, `SMTP_FROM_NAME`                                                      |
| Observability | Optional                | `SENTRY_DSN`, `SENTRY_ENABLED`, `SENTRY_ENVIRONMENT`, `SENTRY_RELEASE`                                                                                           |

Together the two templates list every variable the backend reads (except `NODE_ENV`, a
fallback for `APP_ENV`), each in one of them. Empty `PGSQL_*` values fall back to the defaults in
`src/config/database.ts`, shared by the runtime, `db:create` and drizzle-kit.

## Verification

Use the narrowest check that proves your change, then run the package-level
checks before merging:

```bash
pnpm --filter backend typecheck
pnpm --filter backend test
pnpm --filter backend build
```

For database/schema changes, also run:

```bash
pnpm --filter backend db:generate   # generate migrations from schema changes
pnpm --filter backend db:migrate     # apply them
```

For SMTP changes, verify delivery with:

```bash
pnpm --filter backend mail:test <recipient@example.com> [subject]
```

## Adding a New HTTP Endpoint

A compact end-to-end checklist (see the detailed sections below for each layer):

1. Define or reuse request/response **schemas** in the `shared` package, and
   declare the route's **contract** (method, path, body/query/response types)
   in `packages/shared/src/contracts` (ADR 0005).
2. Create the feature folder `src/app/features/<name>/` and declare the
   **route** in its `routes.ts` with
   `defineRoute({ contract, schemas: { body?, query?, response }, handler, … })`
   from `#app/http/contract-route.js` (or `defineAuthenticatedRoute` inside
   an `authenticatedGroup` for signed-in users), inside the group whose prefix
   starts the contract's path. The compiler checks `schemas` against the
   contract; there is no schema registry (HTTP or WS).
3. Add the feature's routes to the route table, `src/app/http/http-routes.ts`.
4. Keep the **controller** (`<name>-controller.ts`) transport-focused: read
   context, call services, map errors to HTTP status codes.
5. Put business logic in the feature's `<name>-service.ts`.
6. Put database access in the feature's `<name>-repository.ts`.
7. Serialize database rows through the feature's `<name>-transformer.ts`.
8. Add or update **tests** next to them for the route, service, or repository
   behavior. Step by step, and the generator that writes all of it
   (`pnpm gen:resource <name>`): `documentation/en/backend/adding-a-feature.md`.

## Toolchain Notes

- The backend is checked with workspace TypeScript `6.0.3`.
- `tsconfig.json` uses package import aliases like `#app/*`, `#vendor/*`, and `#logger` with explicit relative `paths` targets.
- Do not add `baseUrl` back to backend `tsconfig.json`; TypeScript 6 reports it as deprecated, and TypeScript 7 will stop honoring it.
- Runtime resolution for the same aliases is defined in `package.json#imports`, so keep `tsconfig.json#paths` and `package.json#imports` in sync when aliases change.

## Configuration

Configuration is split across modules in `src/config/` (`app.ts`, `auth.ts`, `database.ts`, `redis.ts`, `disk.ts`, `cookies.ts`, `cors.ts`, `csp.ts`, `csrf.ts`, `mail.ts`, `oauth.ts`, `push.ts`, `session.ts`, `sentry.ts`, `rate-limit.ts`, `throttle-policies.ts`, `websocket.ts`, `ai.ts`, `support.ts`, `turn.ts`, …).

### Auth / proxy environment variables

The backend `.env.example` is the source of truth for runtime auth and proxy flags. The keys below are security-sensitive and should be set deliberately.

#### Environment classification

- `APP_ENV` — descriptive environment name used by logs and general config (`local`, `development`, `staging`, `prod`, `prod-eu`, etc.).
- `APP_IS_PRODUCTION` — explicit production classifier for **security-sensitive fail-fast checks**. Use this when deployment naming is custom or ambiguous. Example: set `APP_IS_PRODUCTION=true` even if `APP_ENV=prod-eu`, `live`, or `prd`.

Recommended rule:

- if your deployment is publicly exposed and should behave like production, set `APP_IS_PRODUCTION=true`
- do **not** rely on custom `APP_ENV` naming alone for security policy
- set this explicitly in Docker / Helm / CI deployment manifests for every production-like environment

#### Trusted proxy / client IP extraction

- `TRUST_PROXY` — enables trust of forwarded client-IP headers (`X-Forwarded-For`, `X-Real-IP`)
- `TRUSTED_PROXY_CIDRS` — comma-separated trusted ingress proxy IPs/CIDRs allowed to supply those headers

Keep `TRUST_PROXY=false` unless requests always arrive through a proxy/load balancer you control. All auth throttles use the resolved client IP, so incorrect proxy trust weakens abuse protection.

Trusted proxy contract:

- origin should not be reachable directly from the public internet
- trusted proxies/load balancers should **append** to `X-Forwarded-For` in the expected chain order
- `X-Real-IP` is trusted only when the direct peer is in `TRUSTED_PROXY_CIDRS`

Example nginx forwarding rule:

```nginx
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
proxy_set_header X-Real-IP $remote_addr;
```

Avoid replacing `X-Forwarded-For` with a raw client-controlled value. The backend expects the trusted proxy to append its view of the chain.

#### Phone auth / SMS verification

- `AUTH_STRICT_REGISTRATION` — defaults to `true`. When enabled, email registration
  returns the generic verification-pending response and email/password login is
  blocked until email confirmation. When set to `false`, a new email user is
  authenticated immediately while the verification email is still sent for later
  confirmation.
- `AUTH_PHONE_ENABLED` — enables phone login/register/link/reset flows
- `AUTH_SMS_PROVIDER` — SMS backend:
    - `unsupported` — safe default, phone flows fail closed
    - `fake` — local/test only
- `AUTH_OTP_HMAC_KEY` — optional dedicated HMAC secret for hashing OTP codes stored in the database; falls back to `APP_KEY`; minimum 32 characters when phone auth is enabled
- `AUTH_SMS_PROVIDER_ALLOW_FAKE` — explicit override required before `AUTH_SMS_PROVIDER=fake` can start
- `AUTH_FAKE_SMS_CODE` — deterministic local/test code; must be explicitly set when fake provider is enabled; the example `123456` is for local/dev only
- `AUTH_SMS_CHALLENGE_TTL_SECONDS` — SMS challenge lifetime
- `AUTH_SMS_RESEND_COOLDOWN_SECONDS` — cooldown between resend attempts
- `AUTH_SMS_MAX_INVALID_ATTEMPTS` — max invalid code submissions per challenge
- `AUTH_SMS_MAX_CONFIRM_ATTEMPTS_PER_IP_PER_HOUR` — per-IP confirm budget
- `AUTH_SMS_MAX_SENDS_PER_PHONE_PER_HOUR` — cross-flow send budget per phone
- `AUTH_SMS_MAX_SENDS_PER_IP_PER_HOUR` — per-IP send/start budget

Fail-fast policy:

- `AUTH_SMS_PROVIDER=fake` is rejected unless `AUTH_SMS_PROVIDER_ALLOW_FAKE=true`
- fake SMS is rejected in production-like environments
- fake SMS also requires an explicit `AUTH_FAKE_SMS_CODE`
- phone auth is rejected unless `AUTH_OTP_HMAC_KEY` or `APP_KEY` is configured with at least 32 characters

#### Email registration / linking throttles

- `AUTH_EMAIL_REGISTER_MAX_ATTEMPTS_PER_EMAIL_PER_HOUR`
- `AUTH_EMAIL_REGISTER_MAX_ATTEMPTS_PER_IP_PER_HOUR`
- `AUTH_EMAIL_LINK_MAX_ATTEMPTS_PER_TARGET_PER_HOUR`
- `AUTH_EMAIL_LINK_MAX_ATTEMPTS_PER_USER_PER_HOUR`
- `AUTH_EMAIL_LINK_COOLDOWN_SECONDS`

These limits protect generic email registration and authenticated email-link flows from abuse without exposing account existence.

### CSRF Protection

The backend uses a synchronizer-token CSRF model for cookie-backed browser requests:

- every Redis session has a `csrfToken`
- legacy sessions without a token are backfilled lazily on the next session load
- login, logout, logout-all, and change-password rotate the session (the previous one — anonymous or signed in — is deleted) and return the fresh `csrfToken` in the response body so the SPA can update its in-memory holder before the next unsafe request. change-password also returns `wsUrl`/`wsToken` for the WebSocket reconnect and `sessionRenewed`: the password is written first, so a failed rotation still answers success with `sessionRenewed: false`
- the cookie of an unchanged session is re-sent at most once an hour (marker key `session_cookie_refresh:<id>`, `SET NX EX`), and dropped from the response if the session was deleted meanwhile (`context.session.beforeSend`)
- the `main/init` bootstrap response also returns the current `csrfToken`
- `session_web` attaches the session `csrfToken` to any response written by the middleware chain itself (the 401 from `auth_guard`, the 403 from `csrf_guard`), so an anonymous visitor — whose `main/init` is rejected before it reaches the handler — still receives the token it needs to sign the login request
- unsafe HTTP methods (`POST`, `PUT`, `PATCH`, `DELETE`) must send the token in `X-CSRF-Token`
- `csrf_guard` is registered after `session_web` and before auth/role guards on cookie-backed route groups
- checks run in order and each can only reject: `Sec-Fetch-Site` (`cross-site` → `fetch_site_cross_site`, unknown value → `fetch_site_invalid`), then `Origin`/`Referer` (`Origin: null` or a malformed origin → `origin_mismatch`), then the token
- `session_web` creates an anonymous session with its own token before `csrf_guard`, so a request without a cookie still has to send that token: an anonymous `POST /auth/login` without it gets `403 token_mismatch` (login CSRF). A request that reaches the guard without any session is rejected
- frontend and API must share a site (same origin or subdomains of one site): with `SameSite=Lax` the session cookie is not sent on cross-site requests
- `OPTIONS` and other safe methods skip token validation
- OAuth redirect/callback is treated as a separate flow protected by OAuth `state`
- on `403 csrf_invalid` with `reason: token_mismatch` the frontend re-reads `main/init` and repeats the request once, only if the session still belongs to the same user (see the frontend README)

The token never leaves the session over HTML. The SPA shell is served as a plain cacheable static file (`Cache-Control: public, max-age=0, must-revalidate` plus an `ETag`, so repeat visits get a `304`), and no session is created while serving it. The SPA holds the token in memory only: it receives it from the `main/init` bootstrap response and refreshes it from every response that rotates it.

Relevant environment variables:

- `CSRF_ENFORCE` — defaults to `true`: violations get `403 csrf_invalid`. `false` is report-only (failures are logged, requests pass) — a diagnostic and rollback switch; every start warns about it, in any environment. Read at startup, so a change needs a restart.
- `CSRF_ALLOWED_ORIGINS` — comma-separated exact origins (no path, no trailing slash) for the Origin/Referer check, for example `https://app.example.com,https://admin.example.com`. Required in production-like environments: the server refuses to start without it. Elsewhere an empty list falls back to the origins of `APP_URL` and `FRONTEND_URL`.
- `CSRF_STRICT_ORIGIN` — defaults to `true`: unsafe requests without both `Origin` and `Referer` are rejected. Browsers always send `Origin` on fetch POST/PUT/PATCH/DELETE; set `false` only for tested legacy clients (every start warns about it).

Rollout recommendation:

1. Set `CSRF_ALLOWED_ORIGINS` before deploying; for a cautious rollout start with an explicit `CSRF_ENFORCE=false`.
2. Review report-only logs (`CSRF validation failed`, with `reason`) for missing tokens, origin mismatches, and stale clients.
3. Fix any client paths that do not refresh or send the token.
4. Remove the explicit `false` (or set `true`) and restart.
5. Roll back enforcement by setting `CSRF_ENFORCE=false` and restarting; keep token generation/header sending enabled while investigating.

### Error Monitoring

Backend Sentry integration is intentionally behind a single service abstraction: `#app/modules/sentry/sentry-service`.

- Do not import `@sentry/node` directly outside the service module.
- Only `logger.error` and `logger.fatal` are forwarded to Sentry from the Pino transport.
- `logger.warn` and `logger.info` remain local and are not reported.
- Unexpected HTTP / WS handler exceptions should be captured with request context when available (`requestId`, `route`, `method`, `userId`).

Relevant environment variables:

- `SENTRY_DSN` — enables backend Sentry when set
- `SENTRY_ENABLED` — hard kill switch for backend Sentry
- `SENTRY_ENVIRONMENT` — Sentry environment tag, defaults to `APP_ENV`
- `SENTRY_RELEASE` — Sentry release tag, typically the commit SHA
- `SENTRY_TRACES_SAMPLE_RATE` — performance trace sample rate, `0` disables tracing

Rollout plan:

1. Keep `SENTRY_ENABLED=false` in all environments until the change is deployed.
2. Enable Sentry in staging first and watch event volume / noise for at least 48 hours.
3. Promote to production only after staging is stable.

## Tech Stack

- uWebSockets.js — HTTP + WebSocket server
- Drizzle ORM + PostgreSQL (pg pool)
- ioredis — session storage, pub/sub, presence
- ArkType — schema engine behind route validation
- Pino + `@sentry/node` — structured logging and error monitoring
- Vitest — testing
- S3-compatible storage (`@aws-sdk/client-s3`; local SeaweedFS in Docker Compose) — file storage
- Nodemailer — transactional email
- Arctic — OAuth (Google, GitHub, ...)
- `@simplewebauthn/server` — passkeys (WebAuthn)
- web-push — Web Push notifications
- AI SDKs — OpenAI, xAI (Grok), Mistral

## Architecture

### Request Flow

End-to-end pipeline of a single HTTP request, with the module that owns each step:

```
                    ┌─────────────────────────┐
                    │         Client          │
                    └────────────┬────────────┘
                                 │ HTTP request
                                 ▼
┌──────────────────────────────────────────────────────────────────┐
│  uWebSockets.js  —  src/vendor/start/server.ts                   │
│  • TLS / HTTP parsing                                            │
│  • dispatches to the matched route                               │
└────────────┬─────────────────────────────────────────────────────┘
             ▼
┌──────────────────────────────────────────────────────────────────┐
│  Router  —  src/vendor/routing/                            │
│  • match prefix + url + method                                   │
│  • extract :params  →  RouteItem                                 │
│  • routes registered from src/app/http/http-routes.ts          │
└────────────┬─────────────────────────────────────────────────────┘
             ▼
┌──────────────────────────────────────────────────────────────────┐
│  collectRequestMetadata  (server.ts)                             │
│  • parse cookies, query, headers, IP synchronously               │
│  • uWS `req` is invalid after the first await — snapshot now     │
└────────────┬─────────────────────────────────────────────────────┘
             ▼
┌──────────────────────────────────────────────────────────────────┐
│  Rate limit  —  src/vendor/utils/rate-limit/http-rate-limit.ts   │
│  L1: one budget per IP for all API requests, then the route /    │
│  group sliding window; both synchronous, before the body         │
│  exceeded? ──►  429  +  Retry-After  +  X-RateLimit-* headers    │
└────────────┬─────────────────────────────────────────────────────┘
             ▼
┌──────────────────────────────────────────────────────────────────┐
│  validateQuery  —  route.queryValidator                          │
│  set? ──► validate flattened query or ValidationError → 422      │
│  not set? ──► httpData.query = null                              │
└────────────┬─────────────────────────────────────────────────────┘
             ▼
┌──────────────────────────────────────────────────────────────────┐
│  readAndParseBody  (server.ts)  —  post / put / patch only       │
│  • no Content-Type + validator: validate {} (422 if it fails),   │
│    415 if a body is framed; no validator: payload = null         │
│  • Content-Type ∉ allowedContentTypes  ──►  415                  │
│  • Content-Length > APP_MAX_*_BODY_SIZE ──►  413 (no read)       │
│  • read up to the per-kind limit (413 while streaming)           │
│  • parse JSON / multipart / urlencoded / text / octet            │
└────────────┬─────────────────────────────────────────────────────┘
             ▼
┌──────────────────────────────────────────────────────────────────┐
│  Route validator  (route.validator)                              │
│  set?  ──►  validate or  ValidationError → 422                   │
│  not set?  ──►  httpData.payload = null  (body dropped)          │
│  get / delete never read a body: a validator there is a          │
│  startup error (defineRoute type + routesHandler)                │
└────────────┬─────────────────────────────────────────────────────┘
             ▼
┌──────────────────────────────────────────────────────────────────┐
│  HttpContext built  —  src/vendor/types/types.d.ts               │
│  { requestId, logger, httpData, responseData, session, auth }    │
└────────────┬─────────────────────────────────────────────────────┘
             ▼
┌──────────────────────────────────────────────────────────────────┐
│  Middleware chain  —  src/app/http/kernel.ts              │
│  group middlewares + route middlewares, executed in order        │
│  e.g.  session_web → csrf_guard → auth_guard → can:users.read    │
│  any middleware that does NOT call next() short-circuits         │
└────────────┬─────────────────────────────────────────────────────┘
             ▼
┌──────────────────────────────────────────────────────────────────┐
│  Controller  —  src/app/features/<name>/                         │
│  transport only: read payload/params/files, map errors to status │
└────────────┬─────────────────────────────────────────────────────┘
             ▼
┌──────────────────────────────────────────────────────────────────┐
│  Service  —  src/app/features/<name>/ (shared: app/shared/<d>/)  │
│  business logic; returns AppResult<T> (better-result + AppError) │
└────────────┬─────────────────────────────────────────────────────┘
             ▼
┌──────────────────────────────────────────────────────────────────┐
│  Repository  —  features/<name>/ (shared: app/shared/<domain>/)  │
│  Drizzle queries against PostgreSQL (pg.Pool)                    │
└────────────┬─────────────────────────────────────────────────────┘
             ▼
┌──────────────────────────────────────────────────────────────────┐
│  Transformer  —  features/<name>/ (shared: app/shared/<domain>/) │
│  DB row → API payload  (bigint→string, ISO dates, hide secrets)  │
└────────────┬─────────────────────────────────────────────────────┘
             ▼
┌──────────────────────────────────────────────────────────────────┐
│  Controller returns response object                              │
│  ↓                                                               │
│  sendResponse  (server.ts)                                       │
│  status + headers + cookies + JSON body  ──►  res.end()          │
│  null/undefined payload: 200 → 204 (no body), other 2xx → same   │
│  status without body, 4xx/5xx → { status, code, message }        │
└────────────┬─────────────────────────────────────────────────────┘
             ▼
                    ┌─────────────────────────┐
                    │         Client          │
                    └─────────────────────────┘
```

Side-channels:

- **Session / auth** — `context.session` (Redis via `#database/redis.js`) and `context.auth` are populated by the `session_web` middleware before `auth_guard` runs.
- **Logging** — every step logs through `context.logger` (Pino, scoped by `requestId`).
- **WebSocket** — same shape, but the chain replaces "readAndParseBody" with `src/vendor/routing/ws-api-dispatcher.ts` and "Controller" with the WS handlers of a feature (`src/app/features/<name>/<name>-ws-controller.ts`). Connection-level state lives in `src/app/realtime/{ws-session-auth, ws-connection-registry, ws-coordinator}.ts`.

### Layer Responsibilities

| Layer           | Purpose         | Rules                                                           |
| --------------- | --------------- | --------------------------------------------------------------- |
| **Controller**  | Transport only  | Parse payload, read auth/params/files, map errors to HTTP codes |
| **Service**     | Business logic  | Orchestrate repos, call transformers, return `AppResult<T>`     |
| **Repository**  | DB boundary     | Only Drizzle queries, no HTTP/session logic                     |
| **Transformer** | Output contract | Convert DB rows to API payloads, handle date serialization      |

The layers are named by file suffix (`*-controller.ts`, `*-service.ts`, `*-repository.ts`,
`*-transformer.ts`) in a feature and in a domain of `app/shared/`; the rules on who may import whom
are in `src/architecture/layering.spec.ts`. The core (`vendor/`) receives what it needs from the
application through its entry calls (`initServer`, `registerWsAppHooks`, `registerErrorReporters`)
and never imports `app/`.

## Project Structure

`vendor/` is the core, `app/` the application; the core imports nothing from `app/`, not even types
(checked by `src/architecture/layering.spec.ts`, see the boundary in
`documentation/en/backend/architecture.md`).

```
src/
├── index.ts                 # startup: registers the error reporters, starts the server and the scheduler
├── vendor/                  # the core: mechanism, no application code
│   ├── start/               # server (initServer gets the routes and the middleware maps), router, static, state
│   ├── routing/             # assemble-route (route from contract + schemas), defineRaw(Ws)Route for tests,
│   │                        #   WS dispatcher, routes doc serialization
│   ├── validation/          # ArkType adapter, raw transport checkers, ValidationError, payload/query validation
│   ├── scheduler/           # scheduler engine: defineJob, schedules, lease, state
│   ├── utils/               # network, middleware executor, session, rate-limit, redis, db, observability
│   │                        #   (error-reporter port), storage, logger, context, env, tooling
│   └── contracts/ types/ constants/
├── app/                     # the application: policy and domains
│   ├── features/            # one folder per feature: routes, controller, service, repository, transformer, specs
│   ├── modules/             # optional modules (ai, oauth, push, sentry, support), removed by the base profile
│   ├── shared/              # code several features share, one folder per domain, layers by file suffix:
│   │                        #   domain, errors (AppError + mapping), http, db, auth (+ mfa), audit, user,
│   │                        #   notifications, communication
│   ├── http/                # route tables (http-routes.ts, ws-routes.ts), kernel.ts (middleware maps),
│   │                        #   guards, contract-route.ts (defineRoute, defineWsRoute, authenticatedGroup)
│   ├── realtime/            # WS side: coordinator, connection registry, session auth, presence, admin channel
│   ├── scheduler/           # app-scheduler.ts and jobs/ (the job registry)
│   ├── ports/               # module ports: what the base code asks of a module
│   └── start/               # WS hooks, error-reporters.ts (module slot), runtime config check
├── config/                  # app.ts, auth.ts, csp.ts, ws-url.ts, throttle-policies.ts, ws-upgrade-throttle.ts, ...
├── database/
│   ├── db.ts                # pg Pool + Drizzle instance
│   ├── transaction.ts       # withTransaction, DbExecutor/DbTransaction (#database/transaction.js)
│   ├── db-errors.ts         # isUniqueViolation, isServerRejection
│   ├── db-clock.ts          # readClockTimestamp (the database clock of audit events)
│   ├── relations.ts         # Drizzle relations (defineRelations)
│   ├── redis.ts             # ioredis client(s)
│   ├── schema.ts            # base table definitions
│   └── modules/             # optional module tables (ai, oauth, push, support)
├── drizzle/
│   └── migrations/          # generated SQL migrations
├── scripts/                 # CLIs: database creation, seed, jobs, VAPID and MFA keys, LLM prompt purge, ...
├── architecture/            # import-graph.ts and layering.spec.ts: the layer rules and the core boundary
└── test-support/            # helpers of the specs (PG/Redis test clients, fixtures)
```

## Path Aliases

| Alias         | Path                      |
| ------------- | ------------------------- |
| `#app/*`      | `src/app/*`               |
| `#config/*`   | `src/config/*`            |
| `#vendor/*`   | `src/vendor/*`            |
| `#database/*` | `src/database/*`          |
| `#drizzle/*`  | `src/drizzle/*`           |
| `#logger`     | `src/vendor/utils/logger` |

```ts
import { db } from '#database/db.js'
import logger from '#logger'
import { defineRoute } from '#app/http/contract-route.js'
```

---

## HTTP Routes

Routes are defined in the `routes.ts` of each feature (`src/app/features/<name>/`) and collected by `src/app/http/http-routes.ts` into one array of groups.

Each group has:

- `prefix` — URL prefix for all routes in the group
- `middlewares` — string keys from `kernel.ts`, applied to every route in the group
- `rateLimit` — optional window/maxRequests applied to the group
- `description` — shown in API docs
- `group` — array of `defineRoute(...)` calls

Every route is declared through its **contract** from `shared/contracts` (ADR 0005): `defineRoute` takes the method and the full path from the contract, and the body, query and response schemas from the route's `schemas` (`#app/http/contract-route.js`). There is no schema registry, for HTTP or WS: a WS route names its schemas the same way (`defineWsRoute`, below). The contract's path must start with the prefix of the group it sits in, otherwise the router refuses to start. Importing `#vendor/routing/define-raw-route.js` or `#vendor/routing/define-ws-route.js` outside tests is an ESLint error (root `eslint.config.ts`).

Individual routes can also declare their own `middlewares`, `rateLimit`, `maxBodySize` and `allowedContentTypes` that stack on top of the group's.

### Route fields

| Field                 | Type         | Default     | Description                                                                                                                                             |
| --------------------- | ------------ | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `contract`            | contract     | —           | Contract from `shared/contracts`: method, full path (`:param` for path params) and the body/query/response types                                        |
| `schemas`             | object       | —           | `{ body?, query?, response }`: the runtime schemas of the contract, checked against its types                                                           |
| `handler`             | `Function`   | —           | Controller method; its context and return type are checked against the route's schemas                                                                  |
| `queryAllowExtra`     | `boolean`    | `false`     | Allows undeclared query keys and strips them from the validated object instead of rejecting the request                                                 |
| `queryArrays`         | `string[]`   | `[]`        | Declares query keys that may appear multiple times and should be collected as arrays                                                                    |
| `allowedContentTypes` | `BodyKind[]` | `['json']`  | Allowed request body content-type kinds for POST/PUT. Non-matching requests are rejected with **415**. A multipart contract sets `['multipart']` itself |
| `maxBodySize`         | `number`     | `undefined` | Per-route body limit in bytes; the smaller of this and the global `APP_MAX_*_BODY_SIZE` applies                                                         |
| `middlewares`         | `string[]`   | `[]`        | Middleware keys from `kernel.ts`, stacked on top of group middlewares                                                                                   |
| `rateLimit`           | `RateLimit`  | `undefined` | Per-route rate limit                                                                                                                                    |
| `description`         | `string`     | `undefined` | Shown in API docs                                                                                                                                       |

The body schema (`validator`), query schema (`queryValidator`) and `ResponseSchema` of the route are not route fields: `defineRoute` fills them from the route's schemas (`body`, `query`, `response`); the response schema drives the docs and the runtime allow-list check (`RESPONSE_VALIDATION_CONTRACT`).

`BodyKind` values: `'json'` · `'multipart'` · `'urlencoded'` · `'text'` · `'octet'`

```ts
// packages/shared/src/contracts/auth.ts — the contract: types first, then method and path
export const authContracts = {
    forgotPassword: contract<
        typeof ForgotPasswordInputSchema.inferIn,
        undefined,
        ForgotPasswordResponse
    >()('post', '/auth/forgot-password'),
    changePassword: contract<
        typeof ChangePasswordInputSchema.inferIn,
        undefined,
        ChangePasswordResponse
    >()('post', '/auth/change-password'),
    // …
}

// src/app/features/auth/routes.ts — the feature form: schemas next to the route
export const credentialRoutes: readonly RouteItem[] = [
    // auth_guard becomes the route's first middleware; the handler gets (context, userId)
    signedInRoute(
        defineAuthenticatedRoute({
            contract: authContracts.changePassword,
            schemas: { body: ChangePasswordInputSchema, response: ChangePasswordResponseSchema },
            handler: CredentialsController.changePassword,
            description: 'Change or set user password',
        }),
    ),
    defineRoute({
        contract: authContracts.forgotPassword, // post /auth/forgot-password
        schemas: { body: ForgotPasswordInputSchema, response: ForgotPasswordResponseSchema },
        handler: CredentialsController.forgotPassword,
        description: 'Request password reset email',
        rateLimit: { windowMs: 60_000, maxRequests: 3 }, // route-level limit
    }),
    // …
]

// src/app/http/http-routes.ts — the route table: it only collects the routes of the features
import { credentialRoutes, signInRoutes /* … */ } from '#app/features/auth/routes.js'
import { avatarRoutes } from '#app/features/avatar/routes.js'
import { healthRoutes } from '#app/features/health/routes.js'

export default [
    ...healthRoutes, // ping and ready: no group, no session
    {
        group: [...signInRoutes, /* … */ ...credentialRoutes],
        description: 'Auth routes',
        middlewares: ['session_web', 'csrf_guard'], // applied to every route in the group
        prefix: 'auth', // every contract path in the group starts with /auth
        rateLimit: { windowMs: 60_000, maxRequests: 10 },
    },
    avatarRoutes, // a feature group, declared in its own folder
]

// src/app/features/avatar/routes.ts — the feature form: schemas next to the route
export const avatarRoutes = authenticatedGroup({
    group: [
        defineAuthenticatedRoute({
            contract: avatarContracts.upload, // multipartContract: allowedContentTypes = ['multipart']
            schemas: { body: EmptyFormInputSchema, response: UploadAvatarResponseSchema },
            handler: AvatarController.uploadAvatar, // (context, userId)
            maxBodySize: multipartBodyLimit(AVATAR_MAX_FILE_BYTES),
            signedInBeforeBody: true,
            description: 'Upload user avatar',
        }),
    ],
    description: 'Avatar routes',
    middlewares: ['session_web', 'csrf_guard'], // auth_guard is added by authenticatedGroup
    prefix: 'avatar',
    rateLimit: { windowMs: 60_000, maxRequests: 10 },
})
```

### Body Size Limits

Limits are applied per content-type kind before the body is read. Override via environment variables:

| Env variable                  | Default            | Applies to                                               |
| ----------------------------- | ------------------ | -------------------------------------------------------- |
| `APP_MAX_JSON_BODY_SIZE`      | 2 097 152 (2 MB)   | `application/json`                                       |
| `APP_MAX_MULTIPART_BODY_SIZE` | 52 428 800 (50 MB) | `multipart/form-data`                                    |
| `APP_MAX_OCTET_BODY_SIZE`     | 52 428 800 (50 MB) | `application/octet-stream`                               |
| `APP_MAX_BODY_SIZE`           | 2 097 152 (2 MB)   | `application/x-www-form-urlencoded`, `text/plain`, other |

Values are bytes: a positive safe integer written in digits; anything else (`1.5`, `1e6`, `Infinity`, `0`) falls back to the default.

Requests that exceed the limit receive **413 Payload Too Large** — early when `Content-Length` is larger, otherwise as soon as the bytes read pass the limit (a body of exactly the limit is accepted). Requests with an unexpected `Content-Type` (not in `allowedContentTypes`) receive **415 Unsupported Media Type**. A route with a `validator` and no `Content-Type`: without a body it is validated as `{}` — 422 only if `{}` fails the schema (optional fields and defaults pass); with a framed body (`Transfer-Encoding` or a non-zero `Content-Length`) — 415. Details: [Request lifecycle](https://blazheiko.github.io/vibe-template/backend/request-lifecycle#тіло-запиту-типи-і-ліміти).

### Rate Limiting

Rate limits are declared per-group or per-route via the `rateLimit: { windowMs, maxRequests }` field. Checks are performed before the body is read — rejected requests never consume the `APP_MAX_*_BODY_SIZE` buffer.

The counter is **per-process, in-memory** (sliding window). If you run multiple Node instances behind a load balancer, each holds its own counter — the effective limit is `maxRequests × N_instances`.

Every response (to a route that has a rate limit configured) carries these headers:

| Header                  | Format                               | Description                                                               |
| ----------------------- | ------------------------------------ | ------------------------------------------------------------------------- |
| `X-RateLimit-Limit`     | integer                              | Maximum requests allowed in the current window (`maxRequests`)            |
| `X-RateLimit-Remaining` | integer                              | Requests remaining in the current window                                  |
| `X-RateLimit-Reset`     | **absolute Unix timestamp, seconds** | Point in time at which the oldest tracked request falls out of the window |
| `Retry-After`           | integer (seconds)                    | Only on **429** responses — seconds until the client may retry            |

`X-RateLimit-Reset` is an absolute Unix timestamp (`seconds since epoch`), **not** a relative delta. Clients should compute `wait = max(0, reset - nowSeconds())`. This matches the GitHub convention — it does not follow RFC 9331 (`RateLimit-*` headers without the `X-` prefix).

When the limit is exceeded the server responds **429 Too Many Requests**:

```json
{
    "message": "Too many requests, please try again later.",
    "retryAfter": 37
}
```

### Nested Groups

Groups can be nested to compose middleware/prefix chains. The prefixes add up, and the contract path of a route must start with the full prefix:

```ts
{
  prefix: 'auth',
  middlewares: ['session_web'],
  group: [
    defineRoute({ contract: authContracts.forgotPassword, schemas: { body: ForgotPasswordInputSchema, response: ForgotPasswordResponseSchema }, handler: CredentialsController.forgotPassword }),

    // nested group — prefix becomes "auth/admin", both session_web and auth_guard apply;
    // its contracts have paths under /auth/admin
    {
      prefix: 'admin',
      middlewares: ['auth_guard'],
      group: [
        defineRoute({ contract: someContracts.stats, handler: SomeController.stats.bind(SomeController) }),
      ],
    },
  ],
}
```

---

## WebSocket Routes

Each feature declares its WS routes in its own `ws-routes.ts` (`src/app/features/admin/ws-routes.ts`, `src/app/features/support/ws-routes.ts`); `src/app/http/ws-routes.ts` only registers them. Same structure as HTTP routes: each route is declared with `defineWsRoute({ contract, schemas, handler })` from `#app/http/contract-route.js`, a WS contract (`wsContract`) from `shared/contracts/ws.ts` (ADR 0006) and its schemas next to it, checked against the contract by the compiler (`EntryCheck`, as for HTTP). The contract path is the event under the API prefix (`/support/support_open_chat` → event `api/support/support_open_chat`).

```ts
// src/app/features/admin/ws-routes.ts
import { AdminOnlineUsersWsResponseSchema } from 'shared/responses'
import { adminWsContracts } from 'shared/contracts'
import type { WsRouteList } from '#app/http/kernel.js'
import { defineWsRoute } from '#app/http/contract-route.js'
import AdminWsController from './admin-ws-controller.js'

export const adminWsRoutes: WsRouteList = [
    {
        group: [
            defineWsRoute({
                contract: adminWsContracts.subscribeOnlineUsers, // no payload
                schemas: { response: AdminOnlineUsersWsResponseSchema },
                handler: AdminWsController.subscribeOnlineUsers,
                description: 'Subscribe current admin websocket to admin online updates',
            }),
        ],
        prefix: 'admin',
        description: 'Admin websocket routes',
        middlewares: ['ws_can:users.read'],
        rateLimit: { windowMs: 60_000, maxRequests: 120 },
    },
    // … leaving the admin channel: a group without a permission
]

// src/app/features/support/ws-routes.ts (excerpt)
defineWsRoute({
    contract: supportWsContracts.chat,
    schemas: { body: SupportChatInputSchema, response: SupportChatResponseSchema },
    handler: SupportWsController.chat,
    description: 'Send a message to the support agent',
})

// src/app/http/ws-routes.ts
export default [...adminWsRoutes, ...supportWsRoutes] satisfies WsRouteList
```

---

## Middleware

Middleware lives in `src/app/http/` and is registered by string key in `src/app/http/kernel.ts`; `src/index.ts` hands its maps to `initServer` together with the routes (`middlewares: appMiddlewares`).

### kernel.ts — middleware registry

```ts
// src/app/http/kernel.ts
import { PERMISSIONS, type Permission } from 'shared/access'

import sessionWeb from '#vendor/utils/middlewares/ws/session-web.js'
import authGuard from '#vendor/utils/middlewares/core/auth-guard.js'
import csrfGuard from '#app/http/csrf-guard.js'
import { permissionGuard } from '#app/http/permission-guard.js'
import { wsPermissionGuard } from '#app/http/ws-permission-guard.js'
import type { Middleware, WsContext } from '#vendor/types/types.js'

// One `can:<permission>` (HTTP) and one `ws_can:<permission>` (WS) per permission
// of the catalog in shared/access; a route names the permission it needs.
const byPermission = <TContext>(
    prefix: string,
    guard: (permission: Permission) => Middleware<TContext>,
): Record<string, Middleware<TContext>> =>
    Object.fromEntries(
        PERMISSIONS.map((permission) => [`${prefix}${permission}`, guard(permission)]),
    )

// Two maps, one per transport: a middleware gets the context type it was written for.
// A route naming a middleware of the other transport fails like an unknown name.
export const httpMiddlewares: Readonly<Record<string, Middleware>> = {
    session_web: sessionWeb,
    csrf_guard: csrfGuard,
    auth_guard: authGuard,
    ...byPermission('can:', permissionGuard),
}

export const wsMiddlewares: Readonly<Record<string, Middleware<WsContext>>> = {
    ...byPermission('ws_can:', wsPermissionGuard),
}
```

### Middleware signature

A middleware receives `(context, next)`. Call `next()` to continue. **Do not call `next()`** to abort the chain and short-circuit the response.

```ts
// src/app/http/permission-guard.ts
import { roleHasPermission, type Permission } from 'shared/access'

import type { HttpContext, Middleware } from '#vendor/types/types.js'
import { userRoleService } from '#app/shared/user/user-role-service.js'
import { forbidden } from '#app/shared/errors/errors.js'
import { appErrorToPayload } from '#app/shared/errors/app-error-payload.js'
import { applyAppErrorStatus } from '#app/shared/errors/apply-service-status.js'
import { rememberActorRole } from '#app/shared/http/audit-actor.js'

// The canonical 403 body, the same for every permission.
function deny(context: HttpContext): void {
    const error = forbidden('Access denied')
    applyAppErrorStatus(context.responseData, error)
    context.responseData.payload = appErrorToPayload(error) // { status: 'error', code: 'forbidden', message: 'Access denied' }
}

export function permissionGuard(permission: Permission): Middleware {
    return async (context: HttpContext, next: () => Promise<void>): Promise<void> => {
        const userId = context.auth.getUserId()
        if (userId === null) {
            deny(context)
            return // ← abort, handler is never called
        }
        const role = await userRoleService.findRole(BigInt(userId)) // read on every request
        if (role === undefined || !roleHasPermission(role, permission)) {
            deny(context)
            return
        }
        rememberActorRole(context, role)
        await next() // ← continue to the next middleware / handler
    }
}
```

### Built-in middleware

| Key                   | Description                                                                                                                                          |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `session_web`         | Loads/creates a Redis session from cookie                                                                                                            |
| `csrf_guard`          | Validates `X-CSRF-Token` on unsafe methods for cookie-backed routes; registered after `session_web` and before `auth_guard`                          |
| `auth_guard`          | Aborts with 401 if `context.auth.check()` is false                                                                                                   |
| `can:<permission>`    | Reads the role from the DB; aborts with 403 `Access denied` if the role lacks the permission (`shared/src/access`)                                   |
| `ws_can:<permission>` | WebSocket routes: answers `403` without calling the handler if `userData.role` lacks the permission or the admin channel of the connection is paused |

---

## Validation (ArkType)

Schemas are defined in the `shared` package and imported in routes.
ArkType is used only as the project schema engine; route registration goes through the backend wrapper layer, not through direct adapter calls in route files.

```ts
// shared/schemas (example, defined in packages/shared)
import { type } from 'arktype'

export const CreateNoteInputSchema = type({
    title: 'string',
    'description?': 'string',
})

export type CreateNoteInput = typeof CreateNoteInputSchema.infer
```

### Using in a route

A route names its schemas next to its contract, and `defineRoute` checks them against it.

```ts
// src/app/features/notes/routes.ts
defineAuthenticatedRoute({
    contract: noteContracts.create, // post /notes
    schemas: { body: CreateNoteInputSchema, response: CreateNoteResponseSchema },
    handler: fromResult(NoteController.createNote),
})
```

Do not wrap schemas manually with `arkValidator(...)`. `defineRoute` / `defineWsRoute` normalize the schema through the active validation wrapper internally (`defaultValidator` in `src/vendor/validation/index.ts`).

### Validation rules

- This backend uses one schema engine across the project: ArkType.
- A route passes the raw schema object (`schemas: { body: SomeSchema, query: SomeSchema, … }`, for WS `schemas: { body, response }` of `defineWsRoute`); `defineRoute` / `defineWsRoute` apply the active wrapper internally. The compiler checks the schemas against the contract's types.
- Do not introduce a second schema engine per-route (`Zod`, `Valibot`, `Yup`, etc.). If the project ever migrates, that is a global refactor, not a local experiment.
- If a rare transport edge case needs a custom validator, treat it as an exception and keep it behind the same validator contract instead of mixing route-level schema engines.

### Reading validated payload in a handler

`getTypedPayload` extracts the already-validated, fully-typed payload from context.
The handler's `HttpContext<TPayload>` is checked by `defineRoute` against the output of the contract's body schema.

```ts
import { getTypedPayload } from '#vendor/validation/get-typed-payload.js'
import type { CreateNoteInput } from 'shared/schemas'

async createNote(context: HttpContext<CreateNoteInput>) {
  const payload = getTypedPayload(context)
  // payload is typed as CreateNoteInput — no casting needed
}
```

### Routes without a body schema

Only `post`, `put` and `patch` read a body. A body schema on `get` / `delete` is a startup error in `routesHandler`: pass data there via `:params` or a query schema.

If the route has **no** `body` schema, the framework discards any incoming body and the controller receives `httpData.payload = null` — even on POST/PUT/PATCH with a JSON body. The raw body is **not** forwarded to the handler.

```ts
// a route without `body` (src/app/features/health/routes.ts)
defineRoute({
    contract: mainContracts.ping,
    schemas: { response: PingResponseSchema },
    handler: HealthController.ping,
})

// in a handler of such a route:
;async (context: HttpContext) => {
    context.httpData.payload // → null, regardless of what the client sent
}
```

Implications:

- Give the contract a `body` schema for any route that needs to read the request body. Without it, the body is unreachable from the handler.
- `getTypedPayload(context)` will throw `Error("Payload is missing")` — this is intentional: it surfaces the missing body schema immediately rather than silently passing empty data to the handler.
- Handlers on routes without a body schema (e.g. `ping`, `main/init`) must not call `getTypedPayload` — they have nothing to read.
- The TypeScript generic on `HttpContext<TPayload>` does **not** reflect runtime nullness, so don't trust typed fields on a route that has no body schema.

---

## Controller

HTTP controllers live in their feature folder (`src/app/features/<name>/<name>-controller.ts`), WS controllers too (`src/app/features/<name>/<name>-ws-controller.ts`).

- Plain objects (not classes) with async handler methods
- Transport-only: parse payload, read auth/params/files, map service errors to HTTP status codes
- No business logic, no raw SQL

Services return a [`better-result`](https://www.npmjs.com/package/better-result)
`Result`. The controller checks it with `Result.isError(result)`, hands the
error to `mapControllerError(context, result.error)` (which sets the HTTP status
and returns the error response body), and otherwise returns `result.value`.

```ts
// A simplified auth controller; the real handlers are in src/app/features/auth/sign-in-controller.ts
// and src/app/features/auth/credentials-controller.ts
import type { HttpContext } from '#vendor/types/types.js'
import { getTypedPayload } from '#vendor/validation/get-typed-payload.js'
import { mapControllerError } from '#app/shared/errors/controller-error.js'
import { authService } from '#app/features/auth/index.js'
import { Result } from 'better-result'
import { unauthorized } from '#app/shared/errors/errors.js'
import type {
    LoginResponse,
    RegisterEmailResponse,
    LogoutResponse,
    ChangePasswordResponse,
} from 'shared'
import type {
    LoginInput,
    RegisterEmailInput,
    ChangePasswordInput,
    EmptyFormInput,
} from 'shared/schemas'

export default {
    async registerByEmail(
        context: HttpContext<RegisterEmailInput>,
    ): Promise<RegisterEmailResponse> {
        context.logger.info('registerByEmail handler')
        const payload = getTypedPayload(context) // typed as RegisterEmailInput
        const result = await authService.registerByEmail(
            payload,
            context.auth,
            context.session,
            context.logger,
            { ipAddress: context.httpData.ip ?? '' },
        )

        if (Result.isError(result)) {
            return mapControllerError(context, result.error)
        }

        return result.value
    },

    async login(context: HttpContext<LoginInput>): Promise<LoginResponse> {
        context.logger.info('login handler')

        const payload = getTypedPayload(context)
        const result = await authService.login(payload, context.auth, context.session)

        if (Result.isError(result)) {
            return mapControllerError(context, result.error)
        }

        return result.value
    },

    async logout(context: HttpContext<EmptyFormInput>): Promise<LogoutResponse> {
        context.logger.info('logout handler')
        const result = await authService.logout(context.auth, context.session)
        if (Result.isError(result)) {
            return mapControllerError(context, result.error)
        }

        return result.value
    },

    // requires the auth_guard middleware on the route
    async changePassword(
        context: HttpContext<ChangePasswordInput>,
    ): Promise<ChangePasswordResponse> {
        context.logger.info('changePassword handler')

        if (!context.auth.check()) {
            return mapControllerError(context, unauthorized())
        }

        const userId = context.auth.getUserId()
        if (userId === null) {
            return mapControllerError(context, unauthorized())
        }

        const payload = getTypedPayload(context)
        const result = await authService.changePassword(BigInt(userId), payload)
        if (Result.isError(result)) {
            return mapControllerError(context, result.error)
        }

        // The password is already changed: a failed renewal is not an error.
        const renewed = await authService.renewSession(context.auth, context.session)
        if (Result.isError(renewed)) {
            context.logger.error(
                { err: renewed.error },
                'Session renewal after password change failed',
            )
            return { status: 'success', sessionRenewed: false }
        }

        return { status: 'success', sessionRenewed: true, ...renewed.value }
    },
}
```

Notes drawn from the real controller:

- Handlers log at entry with `context.logger.info("<name> handler")`.
- Error handling is uniform: `Result.isError(result)` →
  `mapControllerError(context, result.error)`. Controllers do **not** set
  `context.responseData.status` by hand or build ad-hoc error bodies.
- Auth-gated handlers guard with `context.auth.check()` / `context.auth.getUserId()`
  and return `mapControllerError(context, unauthorized())` when missing. Service
  helpers like `unauthorized()` come from `#app/shared/errors/errors.js`.
- Client IP for throttling is read from `context.httpData.ip ?? ""` and passed
  to the service.

### HttpContext fields

| Field                  | Type                                | Description                                                                   |
| ---------------------- | ----------------------------------- | ----------------------------------------------------------------------------- |
| `requestId`            | `string`                            | Unique request ID (for logging/tracing)                                       |
| `logger`               | `Logger`                            | Pino logger scoped to this request                                            |
| `httpData.payload`     | `TPayload \| null`                  | Validated request body                                                        |
| `httpData.params`      | `Record<string, string>`            | URL params (`:userId` etc.)                                                   |
| `httpData.query`       | `TQuery` or `null`                  | Validated query object when route declares `queryValidator`; otherwise `null` |
| `httpData.headers`     | `Map<string, string>`               | Request headers                                                               |
| `httpData.cookies`     | `Map<string, string>`               | Request cookies                                                               |
| `httpData.files`       | `Map<string, UploadedFile> \| null` | Multipart file uploads                                                        |
| `responseData.status`  | `number`                            | HTTP status to send (default 200)                                             |
| `responseData.payload` | `Payload \| null`                   | Override payload (set by middleware)                                          |
| `session`              | `Session`                           | Redis session management                                                      |
| `auth`                 | `Auth`                              | `auth.check()`, `auth.getUserId()`, `auth.login()`, `auth.logout()`           |

### Query validation

Query validation is set up by `defineRoute(...)` from the route's `query` schema and executed in `server.ts`
before the controller runs. The request never exposes raw `URLSearchParams` to
handlers:

- if the route has no `query` schema, `httpData.query` is `null`
- if it has one, `httpData.query` contains the validated
  and typed object produced by ArkType
- invalid query values fail the request with **422 Unprocessable Entity**
- this happens before controller logic, so the handler only sees normalized data

```ts
const ListQuerySchema = type({
    page: [type('string.integer.parse').pipe(type('number > 0')), '=', '1'],
    limit: [type('string.integer.parse').pipe(type('0 < number <= 200')), '=', '50'],
    'userId?': 'string',
})

defineRoute({
    contract: itemContracts.list, // get /items
    schemas: { query: ListQuerySchema, response: ItemListResponseSchema },
    handler: ItemsController.list,
})
```

Short admin example from the current codebase, a route that names its schemas next to it:

```ts
// src/app/features/admin/routes.ts, an authenticatedGroup with prefix 'admin'
defineAuthenticatedRoute({
    contract: adminContracts.users, // get /admin/users
    schemas: {
        query: AdminUserListQuerySchema,
        response: AdminUserListResponseSchema,
    },
    handler: AdminUserController.list,
    description: 'List users with filters (admin)',
})
```

That route reads filters such as `userId`, `role`, `dateFrom`, `dateTo`, `cursor`
and `limit` from `context.httpData.query`, so the controller never parses the
raw query string itself.

How it works in practice:

1. `defineRoute` (and `defineAuthenticatedRoute`) turns the `query` schema into the route's `queryValidator` (strict unless `queryAllowExtra`) and the router registers it with the related flags.
2. `server.ts` reads the URL query string, flattens repeated keys only for the
   names listed in `queryArrays`, and then runs ArkType validation.
3. By default the schema is strict: undeclared keys are rejected with **422**.
4. If `queryAllowExtra: true` is set, extra keys are allowed but stripped from
   the final object before it reaches the controller.
5. Duplicate keys such as `?a=1&a=2` are rejected unless `a` is listed in
   `queryArrays` and the schema expects an array type like `string[]`.

This means the controller should always treat `context.httpData.query` as the
canonical source of truth for query params. In a middleware, where the route
generic type is not available, read `context.httpData.query` and narrow it yourself.

Example for repeated keys:

```ts
const SearchQuerySchema = type({
    'tags?': 'string[]',
})

defineRoute({
    contract: searchContracts.search, // get /search
    schemas: { query: SearchQuerySchema, response: SearchResponseSchema },
    queryArrays: ['tags'],
    handler: SearchController.search,
})
```

With that setup, `?tags=vue&tags=backend` becomes `{ tags: ["vue", "backend"] }`.
Without `queryArrays`, the same request is rejected during validation.

---

## Service

Services live with their owner: `src/app/features/<name>/*-service.ts`, the shared ones in `src/app/shared/<domain>/`, the WebSocket ones in `src/app/realtime/`, a module's in its folder `src/app/modules/<name>/`. They contain all business logic and usually return `AppResult<T>`.

```ts
// src/app/shared/errors/errors.ts
export type AppError =
    | { _tag: 'BadRequest'; message: string; reason?: string }
    | { _tag: 'Unauthorized'; message: string; reason?: string }
    | { _tag: 'Forbidden'; message: string; reason?: string }
    | { _tag: 'NotFound'; resource: string; message: string }
    | { _tag: 'Conflict'; message: string; reason?: string }
    | { _tag: 'RateLimited'; message: string; reason?: string; retryAfterSeconds?: number }
    | { _tag: 'Internal'; publicMessage: string; cause?: unknown }
    | { _tag: 'ServiceUnavailable'; message: string; retryAfterSeconds: number; cause?: unknown }
    | { _tag: 'UpstreamError'; message: string; cause?: unknown }
    | { _tag: 'UpstreamTimeout'; message: string; cause?: unknown }

export type AppResult<T> = Result<T, AppError>

export function badRequest(message: string, reason?: string): AppError
export function unauthorized(message?: string, reason?: string): AppError
export function forbidden(message: string, reason?: string): AppError
export function notFound(resource: string, message: string): AppError
export function conflict(message: string, reason?: string): AppError
export function rateLimited(...): AppError
export function internal(cause: unknown, publicMessage?: string): AppError
export function serviceUnavailable(cause?: unknown): AppError
export function upstreamError(cause?: unknown, message?: string): AppError
export function upstreamTimeout(...): AppError
```

### Service example

A simplified shape of `src/app/features/auth/auth-service.ts` (the real `login` also
spends throttle budgets and compares the password against a dummy hash for unknown
accounts):

```ts
import { Result } from 'better-result'
import { validatePassword } from 'metautil'
import type { Auth, Session } from '#vendor/types/types.js'
import { userRepository } from '#app/shared/user/user-repository.js'
import { userTransformer } from '#app/shared/user/user-transformer.js'
import { unauthorized, type AppResult } from '#app/shared/errors/errors.js'
import { generateWsToken } from '#app/shared/auth/generate-ws-token-service.js'
import { getWsUrl } from '#app/realtime/get-ws-url-service.js'
import type { LoginInput } from 'shared/schemas'

export const authService = {
    async login(
        payload: LoginInput,
        auth: Auth,
        session: Session,
    ): Promise<AppResult<AuthSuccessPayload>> {
        const user = await userRepository.findByEmail(payload.identifier.toLowerCase())
        if (user === undefined || user.password === null) {
            return Result.err(unauthorized('Invalid email or password'))
        }

        const valid = await validatePassword(payload.password, user.password)
        if (!valid) return Result.err(unauthorized('Invalid email or password'))

        await auth.login(String(user.id), session)
        const wsToken = await generateWsToken(user.id)

        return Result.ok({
            status: 'success',
            user: userTransformer.serialize(user),
            wsUrl: getWsUrl(),
            wsToken,
        })
    },
}
```

---

## Repository

Repositories live with their owner: `src/app/features/<name>/*-repository.ts`, the shared ones in `src/app/shared/<domain>/`, a module's in its folder. **Only** Drizzle queries — no HTTP, no session, no formatting. They typically expose an interface plus the implementation, and are imported from their own module (`#app/shared/user/user-repository.js`; `./<name>-repository.js` inside a feature). The transaction helpers (`withTransaction`, `DbExecutor`) and the PostgreSQL error readers (`isUniqueViolation`) are not repositories: they are imported from `#database/transaction.js` and `#database/db-errors.js`.

```ts
// src/app/shared/user/user-repository.ts (excerpt)
import { db } from '#database/db.js'
import { users } from '#database/schema.js'
import type { DbExecutor } from '#database/transaction.js'
import { eq, sql } from 'drizzle-orm'
import type { InferInsertModel, InferSelectModel } from 'drizzle-orm'

export type UserRow = InferSelectModel<typeof users>
export type UserInsert = InferInsertModel<typeof users>
export type UserUpdate = Partial<
    Pick<
        UserInsert,
        'name' | 'email' | 'password' | 'phone' | 'avatar' | 'sessionToken' | 'emailVerifiedAt'
    >
>

export interface IUserRepository {
    create(data: UserInsert, executor?: DbExecutor): Promise<UserRow>
    findById(id: bigint): Promise<UserRow | undefined>
    findByEmail(email: string): Promise<UserRow | undefined>
    update(id: bigint, data: UserUpdate, executor?: DbExecutor): Promise<UserRow | undefined>
    // … plus findByPhone, lockById, admin listings and more
}

export const userRepository: IUserRepository = {
    async create(data) {
        const now = new Date()
        const [created] = await db
            .insert(users)
            .values({ ...data, createdAt: now, updatedAt: now })
            .returning()
        if (created === undefined) throw new Error('Failed to create user')
        return created
    },

    async findById(id) {
        return await db
            .select()
            .from(users)
            .where(eq(users.id, id))
            .limit(1)
            .then((r) => r.at(0))
    },

    async findByEmail(email) {
        // case-insensitive lookup — emails are stored as user typed them
        return await db
            .select()
            .from(users)
            .where(sql`LOWER(${users.email}) = LOWER(${email})`)
            .limit(1)
            .then((r) => r.at(0))
    },

    async update(id, data) {
        await db
            .update(users)
            .set({ ...data, updatedAt: new Date() })
            .where(eq(users.id, id))
        return userRepository.findById(id)
    },
}
```

---

## Transformer

Transformers live with their owner: `src/app/features/<name>/*-transformer.ts`, the shared ones in `src/app/shared/<domain>/` (`user-transformer.ts`). They convert DB rows to API-safe payloads: date stringification, field renaming, hiding internal fields.

```ts
// src/app/shared/user/user-transformer.ts
import type { AuthUser } from 'shared'
import { toIsoDateTime, toIsoDateTimeOrNull } from 'shared/brand'
import type { UserRow } from '#app/shared/user/user-repository.js'
import { toEntityId } from '#app/shared/domain/ids.js'

// The type comes from the response schema; Required<> makes every declared field mandatory.
export type SerializedUser = Required<AuthUser>

export const userTransformer = {
    // An allow-list: a new column reaches the client only when it is listed here and in the
    // schema. password, sessionToken and webauthnUserHandle are never listed.
    serialize(user: UserRow): SerializedUser {
        return {
            id: toEntityId(user.id), // bigint → string for safe JSON
            name: user.name,
            email: user.email,
            phone: user.phone,
            emailVerified: user.emailVerifiedAt !== null,
            emailVerifiedAt: toIsoDateTimeOrNull(user.emailVerifiedAt),
            avatar: user.avatar,
            role: user.role,
            createdAt: toIsoDateTime(user.createdAt),
            updatedAt: toIsoDateTime(user.updatedAt),
        }
    },

    serializeArray(usersData: UserRow[]): SerializedUser[] {
        return usersData.map((u) => userTransformer.serialize(u))
    },
}
```

Notes:

- `id` is converted from `bigint` → `string` so it survives JSON serialization.
- Internal fields like `password` never reach the client: the transformer lists what it answers, not what it drops.
- Dates are emitted in ISO 8601 (`toISOString()`).

---

## Database

### Connection

`src/database/db.ts` creates a `pg.Pool` (up to 10 connections, with a connection timeout and a per-statement `statement_timeout` from `config/database-pool.ts`) and passes it to Drizzle together with the relations from `src/database/relations.ts` (Relational Queries v2). Redis clients live in `src/database/redis.ts` and are shared by sessions, the WS coordinator, and presence services.

```ts
import { drizzle } from 'drizzle-orm/node-postgres'
import pg from 'pg'
import { relations } from './relations.js'

const pool = new pg.Pool({ ...connectionOptions, max: 10 /* timeouts … */ })

const db = drizzle({ client: pool, relations, logger: sqlLoggingEnabled(appConfig) })

export { db, pool }
```

### Schema

All tables are defined in `src/database/schema.ts` using Drizzle's `pgTable` builder.

```ts
// src/database/schema.ts (excerpt)
export const userRoleEnum = pgEnum('user_role', ['user', 'admin'])

export const users = pgTable(
    'users',
    {
        id: bigserial('id', { mode: 'bigint' }).primaryKey(),
        name: varchar('name', { length: 100 }).notNull(),
        email: varchar('email', { length: 255 }), // unique through a LOWER(email) index
        emailVerifiedAt: timestamp('email_verified_at'),
        password: varchar('password', { length: 255 }),
        phone: varchar('phone', { length: 20 }).unique(),
        avatar: varchar('avatar', { length: 500 }),
        role: userRoleEnum('role').notNull().default('user'),
        sessionToken: varchar('session_token', { length: 24 })
            .notNull()
            .unique()
            .$defaultFn(() => nanoid()),
        createdAt: timestamp('created_at').notNull().defaultNow(),
        updatedAt: timestamp('updated_at')
            .notNull()
            .defaultNow()
            .$onUpdate(() => new Date()),
    },
    (table) => [
        uniqueIndex('users_email_unique_non_null_idx')
            .on(sql`LOWER(${table.email})`)
            .where(sql`${table.email} IS NOT NULL`),
    ],
)
```

### Migrations

```bash
pnpm db:create     # create the database if it does not yet exist
pnpm db:generate   # generate SQL migration from schema changes
pnpm db:migrate    # apply pending migrations
pnpm db:studio     # open Drizzle Studio in browser
pnpm db:seed       # seed LLM prompts; --demo adds demo accounts
```

Migrations are stored in `src/drizzle/migrations/`. Configuration is in `drizzle.config.ts` — it reads `PGSQL_*` via `resolveDatabaseConfig()` from `src/config/database.ts`.

---

## WebSocket Controller

WS handlers receive `WsContext` instead of `HttpContext`. There is no `session`
or `auth` on `WsContext` — authentication is handled at connection time and the
resolved user identity is exposed as `context.userData`. `wsData.middlewareData`
remains available for generic middleware state, but controllers should not read
the current user from it. A WS handler returns its error as the reply payload:
`appErrorToPayload(...)` (from `#app/shared/errors/app-error-payload.js`) for an
error the controller raises itself, and `mapWsControllerError(context, error)`
(from `#app/shared/errors/controller-error.js`) for the error of a service
`Result`.

```ts
// src/app/features/support/support-ws-controller.ts
import { Result } from 'better-result'
import type { WsContext } from '#vendor/types/types.js'
import { getTypedPayload } from '#vendor/validation/get-typed-payload.js'
import { supportService } from './support-service.js'
import { appErrorToPayload } from '#app/shared/errors/app-error-payload.js'
import { unauthorized } from '#app/shared/errors/errors.js'
import { mapWsControllerError } from '#app/shared/errors/controller-error.js'
import type { SupportOpenChatInput } from 'shared/schemas'
import type { SupportOpenChatResponse } from 'shared/responses'

export default {
    openChat: async (
        context: WsContext<SupportOpenChatInput>,
    ): Promise<SupportOpenChatResponse> => {
        const { userData } = context
        if (userData?.userId === undefined) {
            return appErrorToPayload(unauthorized())
        }

        const payload = getTypedPayload(context)
        const userId = BigInt(userData.userId)

        // The reply is the admission verdict: a refusal (e.g. 429) is the reply itself.
        const admission = await supportService.admitOpenChat(userId)
        if (Result.isError(admission)) return mapWsControllerError(context, admission.error)

        // Accepted: the work runs on; later failures reach the client as broadcast events.
        void supportService.runOpenChat(
            admission.value,
            userId,
            userData.uuid,
            context.signal,
            payload.language,
        )

        return { status: 'ok' }
    },

    // chat: the same shape with admitChat / runChat
}
```

---

## WebSocket Infrastructure

WS connection state is managed by three modules in `src/app/realtime/`:

| Module                      | Purpose                                                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------- |
| `ws-session-auth.ts`        | Authenticates the WS handshake and resolves connection user identity for `context.userData` |
| `ws-connection-registry.ts` | In-process map of `userId → sockets`; used to fan messages out locally                      |
| `ws-coordinator.ts`         | Cross-instance pub/sub over Redis so multiple Node processes can deliver to the same user   |

Presence and broadcast helpers live in `src/app/realtime/` (`ws-presence-service.ts`, `broadcast-service.ts`, `user-online-service.ts`).

---

## File Uploads (S3)

Files arrive as `context.httpData.files` — a `Map<string, UploadedFile>`.

```ts
import { uploadToS3 } from '#vendor/utils/storage/s3.js'
import { badRequest } from '#app/shared/errors/errors.js'
import { Result } from 'better-result'

const file = context.httpData.files?.get('photo')
if (file === undefined) {
    return Result.err(badRequest('No file uploaded'))
}

const s3Key = `my-notes/${String(userId)}/${randomUUID()}${path.extname(file.filename)}`
await uploadToS3(s3Key, Buffer.from(file.data), file.type)
```

---

## Logging

Each request has a scoped Pino logger available on `context.logger`. Use the global logger for startup/background tasks.

```ts
import logger from '#logger'

// inside a handler or service
context.logger.info('createNote handler')
context.logger.error({ err }, 'Failed to create note')

// outside a request context
logger.info('Server started')
```

When Sentry is enabled, `logger.error` and `logger.fatal` are the only log levels forwarded to Sentry. Keep `warn` / `info` for local observability and routine status messages so Sentry stays focused on actionable incidents.

---

## Available Scripts

```bash
pnpm dev                            # tsx watch src/index.ts (with the shared-source condition)
pnpm build                          # tsc --build
pnpm start                          # node dist/index.js
pnpm clean                          # rm -rf dist node_modules/.tmp
pnpm typecheck                      # tsc --noEmit
pnpm test                           # vitest run
pnpm test:watch                     # vitest (watch mode)
pnpm test:coverage                  # vitest with coverage
pnpm test:redis                     # vitest against a real Redis (vitest.redis.config.ts)
pnpm test:pg                        # vitest against a real PostgreSQL (vitest.pg.config.ts)
pnpm db:create                      # bootstrap empty database (src/scripts/create-database.ts)
pnpm db:create:prod                 # node dist/scripts/create-database.js
pnpm db:generate                    # drizzle-kit generate
pnpm db:migrate                     # drizzle-kit migrate
pnpm db:studio                      # drizzle-kit studio
pnpm db:seed                        # tsx src/scripts/seed.ts
pnpm db:seed:prod                   # node dist/scripts/seed.js
pnpm mail:test                      # send a test email; requires recipient argument
pnpm push:vapid                     # generate a VAPID key pair (--write saves it to .env)
pnpm llm:purge-prompts              # empty stored LLM prompt text (retention job)
pnpm bench:response                 # benchmark the response contract check
```
