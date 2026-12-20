---
sidebar:
    group: reference
    order: 40
---

# Glossary

Terms that appear in the code and in this documentation. Code term names are kept in English, as in the code. The project's term list is the file [`GLOSSARY.md`](https://github.com/Blazheiko/vibe-template/blob/main/GLOSSARY.md) at the repository root: this page follows it (the product language and the names of the backend's structure) and explains those terms for a beginner, with links to the code. A new term goes into `GLOSSARY.md` first, then here, in both locales.

The page has three parts. **Basic concepts** explain general web development and template terms in plain language, with examples. **Product language** names the parts of the app the user sees. **Template terms** describe names from this repository's code.

## Basic concepts

### Endpoint

An address on the server where you can do something: get data, create a record. It consists of an HTTP method and a path, for example `GET /api/main/init`. In the template's code an endpoint is declared as a route via `defineRoute({ contract, handler })` with a contract in `shared/contracts` (see [First route](/en/guide/first-endpoint)).

### HTTP method

The verb of a request that tells the server which action to perform. `GET` — read, `POST` — create or perform an action, `PUT`/`PATCH` — change, `DELETE` — delete. In the template the method determines whether the request body is read (only `POST`, `PUT`, `PATCH`) and whether a CSRF token is required (`POST`, `PUT`, `PATCH`, `DELETE`).

### Status code

A three-digit number in the response that briefly says how the request ended. `200` — success, `401` — you are not signed in, `403` — forbidden, `404` — not found, `422` — the data did not pass validation, `500` — a server error. Error responses in the template also have a `code` field, for example `"code":"validation_failed"`.

### JSON

The text data format the template's API works with: `{"status":"ok","message":"Hello, world!"}`. Both requests with a body and responses are sent as JSON.

### Header

Additional information for a request or response in the form `name: value`. For example, `content-type: application/json` says the body is JSON, and `x-csrf-token` carries the CSRF token. The template's response headers also enable browser protections (`content-security-policy`, `x-frame-options`).

### Cookie

A small record that the server asks the browser to store (the `Set-Cookie` header) and that the browser then adds to every request to that site on its own. In the template the `uapi` cookie contains a signed session identifier. It has the `HttpOnly` flag, so JavaScript on the page cannot see it.

### CSRF

Cross-Site Request Forgery: a third-party site makes the browser send a data-changing request to your site, and the browser adds the session cookie to it on its own. The template defends against this with a `SameSite` cookie, `Sec-Fetch-Site` and `Origin` checks, and a CSRF token in the `x-csrf-token` header. In plain words — [CSRF in plain words](/en/guide/csrf).

### Payload / request body

The data the client sends along with the request, usually as JSON: `{"title":"Buy milk"}`. `GET` has no body; parameters are passed in the query.

### Query parameters

The part of the address after `?`: in `/api/hello?name=Olena` the `name` parameter equals `Olena`. A route describes the allowed parameters via `queryValidator`.

### Session

A way to "remember" the user between requests. After sign-in the server creates a record in Redis and gives the browser a cookie with its identifier. The server recognizes every following request with this cookie as yours. Signing out deletes the record, and the cookie no longer opens anything.

### Authentication and authorization

**Authentication** answers the question "who are you?": sign-in by password, SMS code, or via Google. **Authorization** — "what are you allowed to do?": for example, the admin pages open only to roles with the permission they need. In the template the first is checked by the `auth_guard` middleware (there is a session with a user), the second by `can:<permission>` (the user's role has that permission, see [Roles and capabilities](/en/reference/roles-capabilities)).

### Middleware

A function that runs before your handler and can stop the request. Like a guard at the entrance: it checks the session or CSRF token and either lets the request through or responds with an error. In the template's routes middleware are listed by name: `['session_web', 'csrf_guard', 'auth_guard']`.

### Runtime validation

Checking data while the program is running. TypeScript checks types only at compile time, while data from the client arrives later and can be anything. So incoming data is checked by an arktype schema on every request. An invalid request gets `422` and does not reach your code (see [Validation](/en/backend/validation)).

### Single source of truth

The principle: every fact about the system is described in one place, and everything else is derived from it. In the template the API contract is an arktype schema in `shared`, and the DB structure is a Drizzle schema in `schema.ts`. If you change the description, both the validation and the type change, so copies do not drift apart (see [Where types come from](/en/guide/how-backend-works#where-types-come-from-a-single-source-of-truth)).

### Type inference

When a TypeScript type is not written by hand but obtained from another description. `typeof LoginInputSchema.infer` gives the type from an arktype schema, `InferSelectModel<typeof users>` — the row type of a Drizzle table.

### ORM

A library that lets you work with a database through programming-language code instead of hand-written SQL. The template uses Drizzle ORM: tables are described in TypeScript, and queries like `db.select().from(notes)` are typed.

### Migration

A file with changes to the database structure (create a table, add a column) that is applied once and in order. In the template, migrations are generated by `pnpm --filter backend db:generate` from changes in `schema.ts` and applied by `db:migrate`. This way the database on every machine has the same structure.

### WebSocket

A persistent connection between the browser and the server over which both sides can send messages at any time. Unlike HTTP ("asked — got a response"), the server itself notifies the client about events: a new user is online, part of an AI response. See [WebSocket](/en/backend/websocket).

### Redis

A fast in-memory key-value store that the template runs next to PostgreSQL. The backend keeps sessions, shared request limits, short-lived WebSocket tokens and scheduler job locks in it (see [Services via Docker Compose](/en/guide/services#services-via-docker-compose)).

### Throttling

A limit on the number of attempts: after a few failed sign-ins or codes within a time window the server refuses for a while, so a password or a code cannot be guessed by brute force. In the template these limits for sensitive actions are kept in Redis and described by policies in [`config/throttle-policies.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/throttle-policies.ts) (see [Rate limiting](/en/backend/security#rate-limiting)).

### CSP

Content Security Policy: a response header that tells the browser where a page may load scripts, styles and images from; a script injected by an attacker is then not run. The backend sets this header on its HTML pages and API responses (see [Content-Security-Policy](/en/backend/security#content-security-policy)).

### PWA

Progressive Web App: a web app that can be installed on a phone or a computer like a regular program and runs with a service worker. In the template this is the `pwa` module: the service worker and the "Install App" menu item; without it the frontend stays a plain SPA (see [PWA](/en/frontend/#pwa)).

### Presence

Tracking which users are online right now, that is, have an open WebSocket connection. [`ws-presence-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/realtime/ws-presence-service.ts) updates the online state on connect and disconnect and broadcasts `admin_user_online_upsert` / `admin_user_online_remove` events to the admin channel (see [WebSocket](/en/backend/websocket#what-is-tracked)).

### TOTP / authenticator code

A one-time six-digit code from an authenticator app (Google Authenticator, 1Password and others) that changes every 30 seconds. The template asks for it as the second sign-in step once the user has turned on two-step sign-in (see [Two-step sign-in](/en/backend/mfa#the-second-sign-in-step)).

### Passkey

Sign-in without a password: a key is stored on a device (a phone, a laptop or a hardware key), and the user confirms with the device's fingerprint, face or PIN. In the template a passkey is one of the two-step sign-in factors, built on WebAuthn (see [Passkeys](/en/backend/mfa#passkeys)).

### Step-up

A fresh confirmation before a sensitive action: even when you are signed in, the server asks for a fresh password, TOTP code or passkey if the last proof is older than `AUTH_REAUTH_WINDOW_SECONDS` (300 s by default). The server answers `403` with `reason: 'reauth_required'`, and the frontend shows a dialog and repeats the request (see [Step-up](/en/backend/mfa#step-up)).

### Module

An optional part of the template (`ai`, `support`, `oauth`, `push`, `pwa`, `sentry`, `themes`) that a new project may leave out. Everything a module owns is listed by its manifest `modules/<name>/module.json`, so a module can be taken out or [added later](/en/guide/template-add) (see [Module manifests](/en/backend/modules)).

### Template profile

The set of modules a new project is created with: `base` has no modules, `full` has them all. The profile is chosen with `make new-project NAME=… PROFILE=base|full`, and the modules of each profile are listed in [`modules/profiles.json`](https://github.com/Blazheiko/vibe-template/blob/main/modules/profiles.json) (see [Profiles](/en/backend/modules#profiles)). Not to be confused with the [user profile](#user-profile).

### Slot

A marked place in a base file where a module puts its lines: an anchor comment `// @module-slot <name>` with the modules' blocks under it, for example `// @module-slot app-start` in the frontend's `main.ts`. A file with slots is called an [assembly point](#template-terms); taking a module out removes its blocks from the slots (see [Module manifests](/en/backend/modules#the-manifest)).

## Product language

The names of the parts of the app that the user sees. The list comes from [`GLOSSARY.md`](https://github.com/Blazheiko/vibe-template/blob/main/GLOSSARY.md); interface texts and documentation use exactly these words.

### Account

The user's account, to which their sign-in methods and profile belong (see [Account and profile](/en/backend/account)).

### User profile

The part of the account the user edits themselves: name, avatar, language, time zone and appearance settings (see [Account and profile](/en/backend/account)). Not to be confused with the [template profile](#template-profile).

### Recovery session

A session opened with a recovery code when the second factor is out of reach; only two-step sign-in recovery is allowed in it (see [Recovery](/en/backend/mfa#recovery)).

### Mode

Light, dark or as in the system: the brightness of the interface (see [Preferences, language and time zone](/en/frontend/#preferences-language-and-time-zone)).

### Palette

The set of accent colours of the interface: `ocean` (the default), and with the `themes` module also `mint`, `lavender`, `rose`, `sunset` and `monochrome` ([`shared/src/enums/preferences.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/enums/preferences.ts)).

### Dashboard

The overview page (`/dashboard`) with links to the sections; the user lands on it after sign-in when the sign-in has no target address of its own. Interface label: en "Dashboard", uk "Огляд", pl "Przegląd".

### Account page

The page where the user manages the profile, sign-in methods and sessions (see [Account and profile](/en/backend/account)).

## Template terms

| Term                        | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Learn more                                                        |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| API playground              | A Vue app for developers and QA in its own repository ([Blazheiko/api-playground](https://github.com/Blazheiko/api-playground)). It loads the route description from `GET /api/doc/routes` and lets you call HTTP and WS routes manually. Works when the backend serves `/doc/routes` (`DOC_PAGE=true` and `APP_ENV` `local`, `development` or `dev`)                                                                                                                                                        | [API Playground](/en/playground/), [Routing](/en/backend/routing) |
| AppResult                   | `AppResult<T> = ResultType<T, AppError>` from [`app/shared/errors/errors.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/errors/errors.ts). This is a service result that carries either a value or a typed error instead of an exception. The controller maps it to an HTTP status                                                                                                                                                                                | [Services](/en/backend/services)                                  |
| Assembly point              | A base file where modules plug in as blocks under a `// @module-slot <name>` anchor ([`http-routes.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/http-routes.ts), [`error-reporters.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/start/error-reporters.ts), the job registry…); the only place the base code imports a module. See [Modules](/en/backend/modules).                                                           |
| Branded type                | A primitive type with a phantom mark that distinguishes semantically different values. Example: `EntityId`, the id of a database row as a string; `EntityIdSchema = EntityIdStringSchema.brand('EntityId')` in [`ids.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/brands/ids.ts), so a plain string has to pass the schema before it becomes an `EntityId`                                                                                                                  | [Shared](/en/shared/)                                             |
| Core (`vendor/`)            | [`packages/backend/src/vendor/`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/vendor): the server's mechanism (HTTP/WS, route assembly, validation, middleware execution, sessions, limits, the logger, the engines of the scheduler and the [job queue](/en/backend/queue)). It imports nothing from `app/` and receives what it needs through its entry calls (`initServer`, `registerErrorReporters`); see [the boundary](/en/backend/architecture#the-vendor-app-boundary). |
| CSRF                        | Cross-site request forgery. The protection is attached by the `csrf_guard` middleware for unsafe methods (`post`, `put`, `patch`, `delete`) when a session is present. By default `CSRF_ENFORCE=true`: violations get `403`; `false` only logs them                                                                                                                                                                                                                                                          | [Authentication and security](/en/backend/security#csrf)          |
| Synchronizer-token CSRF     | A CSRF model in which the server stores `csrfToken` (32 bytes, base64url) in the session, and the client sends it in the `x-csrf-token` header. The comparison is done via `timingSafeEqual` ([`csrf-guard.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/csrf-guard.ts))                                                                                                                                                                                           | [Authentication and security](/en/backend/security#csrf)          |
| Cursor page (keyset cursor) | A page of a list that starts after the last row of the previous one: the answer `{ items, nextCursor }`, where `nextCursor` is an opaque `v1.<payload>` text with the list's tag and the key of the last row ([`keyset.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/db/keyset.ts)). The client stops only on `nextCursor: null`; a broken or foreign cursor is `400 invalid_cursor` ([Pagination](/en/backend/repositories#pagination))                       |
| defineRoute / defineWsRoute | Helpers for declaring HTTP and WS routes: `defineRoute` takes a contract (method, path) and its schemas next to it (`schemas`), `defineWsRoute` likewise a WS contract and its schemas next to it; both with a `handler` and a description ([`contract-route.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/contract-route.ts))                                                                                                                                     | [Routing](/en/backend/routing)                                    |
| Delegation policy           | The roles a holder of a role may both give and take away: `assignableRoles` in `ROLE_DEFINITIONS` ([`shared/access`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/access/index.ts)). `user_admin`: only `user`, `support_operator`, `kb_editor`; `admin`: all                                                                                                                                                                                                                    |
| Embedding                   | A vector representation of text for knowledge base search. The `embedding` column has type `vector(1536)` in [`schema.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/schema.ts)                                                                                                                                                                                                                                                                                     | [AI](/en/backend/ai), [Database](/en/backend/database)            |
| Error reason (`reason`)     | A machine code in an error body next to the general `code` (`invalid_cursor`, `token_mismatch`…). Only from the catalog [`shared/src/errors/reasons.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/errors/reasons.ts) (`ErrorReason`, `isErrorReason`); the transport exit removes an unknown `reason`, and in tests it is a failure. The frontend shows its own text for it ([Errors and responses](/en/backend/errors))                                                     |
| ETag                        | A cache validator for static files served by the server. A `304` response is returned when `If-None-Match` matches                                                                                                                                                                                                                                                                                                                                                                                           | [Caching and ETag](/en/backend/caching-etag#etag)                 |
| Knowledge base              | Support articles managed by the admin (the `/admin/knowledge-base*` routes). They are used in support AI for embedding search                                                                                                                                                                                                                                                                                                                                                                                | [AI](/en/backend/ai#support-ai-and-the-knowledge-base)            |
| Middleware                  | A `(context, next)` function in a route's chain: `session_web`, `csrf_guard`, `auth_guard`, `can:<permission>` (WS: `ws_can:<permission>`), etc.                                                                                                                                                                                                                                                                                                                                                             | [Routing](/en/backend/middlewares)                                |
| Permission                  | A right to a group of routes from the closed catalog `PERMISSIONS` ([`shared/access`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/access/index.ts)), for example `kb.write`, `users.read`. Permissions are not stored in the DB: they are computed from the catalog. A route requires one with `can:<permission>` / `ws_can:<permission>`                                                                                                                                       |
| pgvector                    | The PostgreSQL `vector` extension required for the embedding column of the `support` module. The module's migration installs it (`CREATE EXTENSION IF NOT EXISTS vector`)                                                                                                                                                                                                                                                                                                                                    | [Database](/en/backend/database)                                  |
| Production-like mode        | `appConfig.isProductionLike`: `APP_IS_PRODUCTION`, and if it is not set, `APP_ENV`/`NODE_ENV` with the value `production`/`prod`. Enables the `__Host-` cookie and forbids fake SMS                                                                                                                                                                                                                                                                                                                          | [Configuration](/en/backend/configuration#production-like-mode)   |
| Prompts (retained prompt)   | Saved AI system prompts that the admin edits and tests (the `/prompts` routes). The backend has no "retained prompt" term (the phrase "retained support prompts" appears only in the text of [`AiPolicy.vue`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/views/AiPolicy.vue)): in code it is the `llm_system_prompts` table (`llmSystemPrompts` in [`schema.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/schema.ts))              | [AI](/en/backend/ai#prompts)                                      |
| Queue job                   | Work done "once, but reliably", put in the `jobs` table with `enqueue(job, payload, { tx })`, in the data's transaction when needed: the worker runs it with retries up to `maxAttempts`, statuses `pending`, `running`, `done`, `dead`; a `sensitive` payload is encrypted with `QUEUE_PAYLOAD_KEYS`. `defineAppQueueJob` declares a type ([Job queue](/en/backend/queue))                                                                                                                                  |
| Scheduler job               | Periodic work on a schedule (`defineJob`, jobs in [`app/scheduler/jobs`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/scheduler/jobs), the engine `vendor/scheduler`): it finds the matching rows itself and runs on each schedule under a Redis lease, so only one replica runs it at a time ([Background jobs](/en/backend/scheduler#jobs))                                                                                                                               |
| Realtime (`app/realtime/`)  | [`app/realtime/`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/realtime): the application's WebSocket side — the coordinator, the connection registry, presence, the `admin` channel.                                                                                                                                                                                                                                                                                       |
| Repository                  | The DB access layer via Drizzle, for example [`user-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/user/user-repository.ts). Services work with tables through repositories                                                                                                                                                                                                                                                                            | [Repositories](/en/backend/repositories)                          |
| Role                        | One per user, the `users.role` column (enum `user_role`): `user`, `support_operator`, `kb_editor`, `user_admin`, `admin`. Determines the set of permissions ([Roles and capabilities](/en/reference/roles-capabilities))                                                                                                                                                                                                                                                                                     |
| Session                     | The state of an authenticated browser in Redis. The client keeps its identifier in an HTTP-only cookie ([`config/session.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/session.ts)). The `session_web` middleware                                                                                                                                                                                                                                                    | [Authentication and security](/en/backend/auth#sessions)          |
| Shared code (`app/shared/`) | [`app/shared/<domain>/`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/shared): code several features use (domains `auth`, `user`, `audit`, `errors`…), its layers named by file suffix as in a feature.                                                                                                                                                                                                                                                                     |
| Staff role                  | A role with at least one permission (`isStaffRole`), i.e. any but `user`. Opens the admin area; needs a verified email (CHECK `users_staff_role_verified_email`)                                                                                                                                                                                                                                                                                                                                             |
| Support chat                | A user's chat with the AI support agent over WebSocket (the WS routes `support_open_chat`, `support_chat`) and the HTTP history `/support/chat/history`                                                                                                                                                                                                                                                                                                                                                      | [AI](/en/backend/ai), [WebSocket](/en/backend/websocket)          |
| Test data factory           | `createFactories(import.meta.url)` from [`test-support/factories`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/test-support/factories/index.ts): `makeUser`, `makeAdmin`, `nextEmail`, `nextPhone` for PG tests, with values unique across files; a manual `insert(users)` in a PG test only from the list of exceptions ([Testing](/en/backend/testing#test-data-factories))                                                                                                  |
| Transformer                 | A function that serializes a DB row into its public form. For example, [`user-transformer.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/user/user-transformer.ts) answers only the fields it lists (never `password` or `sessionToken`) and turns `id` and dates into strings                                                                                                                                                                                    | [Transformers](/en/backend/transformers)                          |
| VAPID                       | A key pair that identifies the server for Web Push. The public key is served at `GET /push-subscriptions/vapid-public-key`                                                                                                                                                                                                                                                                                                                                                                                   | [Web Push](/en/backend/web-push-notification#what-vapid-keys-are) |
| WebSocket token             | The token returned by `/main/init` and `/main/update-ws-token` (both under `auth_guard`). It is stored in Redis for 60 s ([`generate-ws-token-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/generate-ws-token-service.ts)), and the frontend passes it on WS upgrade                                                                                                                                                                                | [WebSocket](/en/backend/websocket#getting-a-token-over-http)      |
