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

## Layers and the path of one request

A feature's code is split into layers, and a request passes them in one order:

```mermaid
flowchart LR
  R["Route<br/>routes.ts"] --> C["Controller<br/>*-controller.ts"]
  C --> S["Service<br/>*-service.ts"]
  S --> Repo["Repository<br/>*-repository.ts"]
  Repo --> DB[("PostgreSQL")]
  S --> T["Transformer<br/>*-transformer.ts"]
```

- **Route** says which URL and which body schema lead to which controller.
- **Controller** takes the validated data from `context` and calls the service.
- **Service** holds the business rules; it returns expected errors as a `Result` instead of throwing (only a DB or Redis failure throws).
- **Repository** runs the database queries through Drizzle.
- **Transformer** builds the response object from a database row, without sensitive fields.

This is how `PATCH /api/account/profile` (change the name and preferences) goes through the `account` feature:

1. [`features/account/routes.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/account/routes.ts): the route `contracts.updateProfile` in the `account` group with the middleware `session_web → csrf_guard → auth_guard`; the schema `UpdateProfileInputSchema` validates the body.
2. [`account-controller.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/account/account-controller.ts): `AccountController.updateProfile` passes the body and the session token to the service and returns the result through `respond`.
3. [`account-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/account/account-service.ts): `accountService.updateProfile` checks the time zone, the change limit and the session, then writes the name (when it is sent) and the preferences in one transaction.
4. [`user-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/user/user-repository.ts) and [`user-preferences-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/user/user-preferences-repository.ts): `updateNameIfSessionToken` and `applyPatch` run the SQL.
5. [`profile-transformer.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/account/profile-transformer.ts): `profileTransformer.serialize` builds the profile for the response.

The code of every step, with explanations, is in the guide [From an HTTP request to the controller](/en/guide/http-request) and [From the controller to the HTTP response](/en/guide/http-response).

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
| [app](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app)                   | Application logic: `features` (one folder per domain), `modules` (optional modules `ai`, `oauth`, `push`, `sentry`, `support`), `shared` (shared domains), `http` (`http-routes.ts`, `ws-routes.ts`, `kernel.ts`, `contract-route.ts`, guards), `realtime`, `scheduler` (`app-scheduler.ts`, `jobs/`), `queue`, `ports`, `start`                                           |
| [config](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config)             | Configuration modules: `app`, `auth`, `cookies`, `cors`, `csp`, `csrf`, `database`, `redis`, `session`, `mail`, `disk`, `push`, `ai`, `mfa`, `webauthn`, `oauth`, `sentry`, `rate-limit`, `throttle-policies`, etc.                                                                                                                                                        |
| [vendor](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor)             | Infrastructure core (imports nothing from `app/`): `start/` (`server.ts`, `router.ts`, `static-server.ts`, `state.ts`), `routing/`, `validation/`, `scheduler/`, `queue/`, `utils/` (network, middlewares, session, rate-limit, redis, db, observability, storage, logger…), `contracts/`, `constants/`, `types/`                                                          |
| [database](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database)         | PostgreSQL (`db.ts`) and Redis (`redis.ts` and `redis-*.ts`) connections, transactions (`transaction.ts`), DB errors (`db-errors.ts`), base schema (`schema.ts`), module tables (`modules/*.ts`), relations (`relations.ts`) and readiness checks                                                                                                                          |
| [drizzle](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle)           | Migrations (`migrations/`, one folder per migration)                                                                                                                                                                                                                                                                                                                       |
| [test-support](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/test-support) | Test helpers: temporary PostgreSQL database, test Redis, factories (`factories/`), image fixtures                                                                                                                                                                                                                                                                          |
| [architecture](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/architecture) | Architecture specs over the whole `src/`: the import graph (`import-graph.ts`), the layer, feature, module and core-boundary rules, cycles (`layering.spec.ts`); the type contract of `shared` as a consumer compiles it ([`shared-time-units.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/architecture/shared-time-units.spec.ts)) |
| [scripts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/scripts)           | CLI scripts: `create-database.ts`, `seed.ts` and `seed/`, `run-job.ts`, `mfa-keys.ts`, `check-migration-drift.ts`, `send-test-email.ts` and more ([README](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/scripts/README.md))                                                                                                                   |

### Directory tree

Top levels only; the contents of each folder are on [GitHub](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src). Tests (`*.spec.ts`, `*.test.ts`) live next to the code.

```text
packages/backend/src/
├── index.ts          # entry point: module bootstrap/startup, server & scheduler start, graceful shutdown
├── app/              # the application (your code)
│   ├── features/     #   one folder per domain: routes.ts, controller, service, repository, transformer, tests
│   ├── modules/      #   optional modules ai, oauth, push, sentry, support (the base profile removes them)
│   ├── shared/       #   code several features share, by domain: audit, auth, communication, db, domain, errors, http, notifications, user
│   ├── http/         #   route tables, defineRoute / authenticatedGroup, middleware registry (kernel.ts), guards
│   ├── realtime/     #   WebSocket: coordinator, connection registry, presence, broadcast-service
│   ├── scheduler/    #   scheduler jobs (jobs/) and app-scheduler.ts
│   ├── queue/        #   job queue: PG store, enqueue, type registry, worker
│   ├── ports/        #   ports of optional modules
│   └── start/        #   WS hooks, error reporters, configuration check
├── config/           # one module per subsystem (reads and validates env)
├── vendor/           # the template's core (imports nothing from app/)
│   ├── start/        #   uWS server, router, static files, process state
│   ├── routing/      #   route assembly from contracts, WS dispatcher, /doc/routes
│   ├── validation/   #   ArkType adapter, raw transport checkers, ValidationError
│   ├── scheduler/    #   scheduler engine
│   ├── queue/        #   job queue engine
│   ├── utils/        #   network, middleware, sessions, rate limit, Redis, DB, logger, S3…
│   ├── contracts/    #   the Validator<T> interface
│   ├── constants/    #   shared constants
│   └── types/        #   types.d.ts (HttpContext, RouteConfig…)
├── database/         # PostgreSQL and Redis connections, transactions, schema, relations, module tables (modules/)
├── drizzle/          # drizzle-kit migrations, one folder per migration
├── scripts/          # CLI scripts (seed, run-job, mfa-keys, user-set-role…)
├── architecture/     # architecture specs (import graph, layer rules)
└── test-support/     # temporary DB, test Redis, factories, fixtures
```

A new domain is added the same way every time: a folder `features/<name>/` with its repository, transformer, service, controller and `routes.ts`, and a line in `app/http/http-routes.ts`. Step by step: [Adding a feature](/en/backend/adding-a-feature).

Modules are imported through the aliases `#app/*`, `#config/*`, `#vendor/*`, `#database/*`, `#drizzle/*` and `#logger`; see [Project structure](/en/guide/project-structure).

Request and response contracts (method, path, schemas) are described in the [`shared`](/en/shared/) package.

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
