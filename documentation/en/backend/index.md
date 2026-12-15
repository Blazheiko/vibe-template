---
sidebar:
    group: backend
    order: 20
    label: Overview
---

# Backend overview

::: tip First time here?
This page is a technical overview. If you are just getting to know the template, start with [How the backend works](/en/guide/how-backend-works): it explains in plain words the path of a request and why the layers are needed.
:::

The `backend` package ([packages/backend](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend)) is an HTTP and WebSocket server in TypeScript (ES modules), built on uWebSockets.js. The entry point is [src/index.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/index.ts); in development it is run via `tsx watch`, in production as `node dist/index.js` (see [Scripts](/en/reference/scripts)).

## Stack

Based on the dependencies in [packages/backend/package.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/package.json):

| Purpose               | Dependencies                                                  |
| --------------------- | ------------------------------------------------------------- |
| HTTP/WebSocket server | `uWebSockets.js` (`v20.72.0` from GitHub)                     |
| DB                    | `drizzle-orm` / `drizzle-kit` `1.0.0-rc.5`, `pg` (PostgreSQL) |
| Validation            | `@arktype/type`                                               |
| Redis                 | `ioredis`                                                     |
| Monitoring and logs   | `@sentry/node`, `pino`, `pino-pretty`                         |
| File storage          | `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`         |
| Mail                  | `nodemailer`                                                  |
| Push notifications    | `web-push`                                                    |
| AI                    | `ai`, `@ai-sdk/xai`, `openai`, `@mistralai/mistralai`         |
| OAuth and passkeys    | `arctic`, `@simplewebauthn/server`                            |
| Utilities             | `better-result`, `dotenv`, `luxon`, `metautil`, `nanoid`      |
| Contracts             | `shared` (`workspace:*`)                                      |

Tests use Vitest, the build is `tsc --build tsconfig.build.json` with a reference to `../shared` ([tsconfig.build.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/tsconfig.build.json), [tsconfig.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/tsconfig.json)).

## `src` structure

| Directory                                                                                              | Contents                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [app](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app)                   | Application logic: `features` (one folder per domain), `modules` (optional modules `ai`, `oauth`, `push`, `sentry`, `support`), `shared` (shared domains), `http` (`http-routes.ts`, `ws-routes.ts`, `kernel.ts`, `contract-route.ts`, guards), `realtime`, `scheduler` (`app-scheduler.ts`, `jobs/`), `ports`, `start`                                                    |
| [config](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config)             | Configuration modules: `app`, `auth`, `cookies`, `cors`, `csp`, `csrf`, `database`, `redis`, `session`, `mail`, `disk`, `push`, `ai`, `mfa`, `webauthn`, `oauth`, `sentry`, `rate-limit`, `throttle-policies`, etc.                                                                                                                                                        |
| [vendor](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor)             | Infrastructure core (imports nothing from `app/`): `start/` (`server.ts`, `router.ts`, `static-server.ts`, `state.ts`), `routing/`, `validation/`, `scheduler/`, `utils/` (network, middlewares, session, rate-limit, redis, db, observability, storage, logger…), `contracts/`, `constants/`, `types/`                                                                    |
| [database](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database)         | Connections (`db.ts`, `redis.ts`), transactions and helpers (`transaction.ts`, `db-errors.ts`, `db-clock.ts`, `ids.ts`, `pool-options.ts`, `readiness-probe.ts`, `session-check-db.ts`), base schema (`schema.ts`), module tables (`modules/*.ts`) and relations (`relations.ts`)                                                                                          |
| [drizzle](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle)           | Migrations (`migrations/`, one folder per migration)                                                                                                                                                                                                                                                                                                                       |
| [test-support](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/test-support) | Test helpers: temporary PostgreSQL database, test Redis, factories (`factories/`), image fixtures                                                                                                                                                                                                                                                                          |
| [architecture](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/architecture) | Architecture specs over the whole `src/`: the import graph (`import-graph.ts`), the layer, feature, module and core-boundary rules, cycles (`layering.spec.ts`); the type contract of `shared` as a consumer compiles it ([`shared-time-units.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/architecture/shared-time-units.spec.ts)) |
| [scripts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/scripts)           | CLI scripts: `create-database.ts`, `seed.ts` and `seed/`, `run-job.ts`, `mfa-keys.ts`, `check-migration-drift.ts`, `send-test-email.ts` and more ([README](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/scripts/README.md))                                                                                                                   |

### Directory tree

Tests (`*.spec.ts`, `*.test.ts`) live next to the code and are not shown in the tree.

```text
packages/backend/src/
├── index.ts                  # entry point: module bootstrap/startup, server & scheduler start, graceful shutdown
├── app/                      # application logic (your code)
│   ├── features/             # one folder per domain: repository, transformer, service,
│   │                         #   controller, routes.ts / ws-routes.ts (schemas next to the route), jobs.ts, tests
│   │   ├── health/           #   ping, ready (liveness and readiness probes)
│   │   └── account/  admin/  auth/  avatar/  llm-usage/  main/  mfa/  notifications/
│   │       oauth/  prompts/  push-subscriptions/  support/
│   ├── modules/              # optional modules (removed by the base profile)
│   │   ├── ai/               #   provider, adapters/ (OpenAI, xAI, Mistral), usage/ (accounting, budget), tool-types.ts
│   │   ├── oauth/            #   ports.ts, routes.ts
│   │   ├── push/             #   config.ts, ports.ts, routes.ts
│   │   ├── sentry/           #   bootstrap.ts, config.ts, error-reporter.ts, sentry-service.ts
│   │   └── support/          #   config.ts, pgvector.sql, routes.ts, ws-routes.ts, seed.ts, seed-prompts.ts
│   ├── shared/               # code several features share (layers by file suffix)
│   │   ├── audit/            #   audit log, actor, retention
│   │   ├── auth/             #   sessions, throttle, one-time tokens, SMS providers, mfa/ (TOTP, policies)
│   │   ├── communication/    #   user-online-repository.ts
│   │   ├── db/               #   transaction-result.ts
│   │   ├── domain/           #   email.ts, ids.ts, secrets.ts, wire.ts
│   │   ├── errors/           #   AppError, app-error-payload, apply-service-status, controller-error, report-app-error
│   │   ├── http/             #   audit-actor.ts, require-user-id.ts, upload-limits.ts
│   │   ├── notifications/    #   email-service.ts, email-templates.ts
│   │   └── user/             #   user-repository, user-preferences-repository, user-transformer, roles
│   ├── http/                 # application HTTP and WS layer
│   │   ├── http-routes.ts    #   HTTP route table: collects routes.ts of features and modules
│   │   ├── ws-routes.ts      #   WS route table: collects ws-routes.ts of features and modules
│   │   ├── contract-route.ts #   defineRoute, defineAuthenticatedRoute, authenticatedGroup, defineWsRoute
│   │   ├── kernel.ts         #   middleware registries (httpMiddlewares, wsMiddlewares)
│   │   └── csrf-guard.ts  permission-guard.ts  ws-permission-guard.ts  response-schema-guards.ts
│   ├── realtime/             # WS infrastructure: ws-coordinator, ws-connection-registry, ws-session-auth,
│   │                         #   broadcast-service, ws-presence, admin-ws-channel, role/session sync
│   ├── scheduler/            # app-scheduler.ts and jobs/ (index.ts registry, retention jobs)
│   ├── queue/                # job queue: queue-repository (PG), queue-service (enqueue), jobs/ (registry), app-queue-worker
│   ├── ports/                # index.ts, types.ts — ports of optional modules
│   └── start/                # index.ts (WS hooks), error-reporters.ts, validate-runtime-config.ts
├── config/                   # one module per subsystem: app, auth, cors, csp, csrf, database,
│                             #   redis, session, mail, disk, push, ai, mfa, webauthn, oauth, sentry, rate-limit…
├── vendor/                   # the template's infrastructure core (imports nothing from app/)
│   ├── start/                #   server.ts, router.ts, static-server.ts, static-build-meta.ts, state.ts
│   ├── routing/              #   assemble-route.ts, contract-types.ts, ws-api-dispatcher.ts, serialize-routes.ts,
│   │                         #   define-raw-route.ts and define-ws-route.ts (tests only)
│   ├── validation/           #   adapters/ (ArkType), checkers/ (cookie, header, parameter), errors/,
│   │                         #   validate-route-payload, validate-response, ws-message-validator
│   ├── scheduler/            #   scheduler engine: scheduler.ts, job.ts, schedule.ts, job-lease.ts, scheduler-state.ts
│   ├── queue/                #   queue engine: job.ts, worker.ts, store.ts (QueueStore), payload.ts, backoff.ts
│   ├── utils/                #   context, crypto (secret-box, key-list), db, env, errors, helpers, middlewares, network, observability,
│   │                         #   rate-limit, redis, session, storage (S3), tooling, logger.ts
│   ├── contracts/            #   validator.ts — Validator<T> interface
│   ├── constants/            #   shared constants, mime-types
│   └── types/                #   types.d.ts
├── database/                 # db.ts, redis.ts, schema.ts, relations.ts, transaction.ts, db-errors.ts,
│   │                         #   db-clock.ts, ids.ts, pool-options.ts, readiness-probe.ts, session-check-db.ts
│   └── modules/              #   module tables: ai.ts, oauth.ts, push.ts, support.ts
├── drizzle/
│   └── migrations/           # generated by drizzle-kit, one folder per migration
├── scripts/                  # CLI: create-database, seed (+ seed/), run-job, mfa-keys, user-set-role, send-test-email…
├── architecture/             # architecture specs: import-graph.ts, layering.spec.ts, shared-time-units.spec.ts
└── test-support/             # temporary DB, test Redis, factories/, fixtures
```

A new domain is added the same way every time: a folder `features/<name>/` with its repository, transformer, service, controller and `routes.ts`, and a line in `app/http/http-routes.ts`. Step by step: [Adding a feature](/en/backend/adding-a-feature).

Modules are imported through the aliases `#app/*`, `#config/*`, `#vendor/*`, `#database/*`, `#drizzle/*` and `#logger`; see [Project structure](/en/guide/project-structure).

Business logic is laid out in the layers `repository → transformer → service → controller → route`, and request/response contracts are described in `shared` ([README.md](https://github.com/Blazheiko/vibe-template/blob/main/README.md)).

## Where to next

- [Architecture](/en/backend/architecture)
- [Request lifecycle](/en/backend/request-lifecycle)
- [Configuration](/en/backend/configuration)
- [Routing](/en/backend/routing)
- [Middleware](/en/backend/middlewares)
- [Database](/en/backend/database)
- [Authentication](/en/backend/auth)
- [Social login](/en/backend/oauth)
- [Security](/en/backend/security)
- [Adding a feature](/en/backend/adding-a-feature)
