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
| OAuth                 | `arctic`                                                      |
| Utilities             | `better-result`, `dotenv`, `luxon`, `metautil`, `nanoid`      |
| Contracts             | `shared` (`workspace:*`)                                      |

Tests use Vitest, the build is `tsc --build` with a reference to `../shared` ([tsconfig.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/tsconfig.json)).

## `src` structure

| Directory                                                                                              | Contents                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [app](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app)                   | Application logic: `features` (one folder per domain), `controllers` (ws, shared), `middlewares`, `repositories`, `transformers`, `services`, `routes` (`http-routes.ts`, `ws-routes.ts`), `routing` (`contract-route.ts`, `contract-registry.ts`, `define-ws-route.ts`, `define-raw-route.ts` for tests), `routes/contract-schemas` (the schema registry of the WS routes), `start`, `state`, `validate`, `websocket` |
| [config](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config)             | Configuration modules: `app`, `auth`, `cookies`, `cors`, `csp`, `csrf`, `database`, `redis`, `session`, `mail`, `disk`, `push`, `ai`, `oauth`, `sentry`, etc.                                                                                                                                                                                                                                                          |
| [vendor](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor)             | Infrastructure core: `start/` (`server.ts`, `router.ts`, `static-server.ts`), `utils/` (logger, session, rate-limit, storage, validation…), `contracts/`, `types/`                                                                                                                                                                                                                                                     |
| [database](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database)         | Connections (`db.ts`, `redis.ts`), schema (`schema.ts`) and relations (`relations.ts`)                                                                                                                                                                                                                                                                                                                                 |
| [db](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/db)                     | The `create-database.ts` and `seed.ts` scripts                                                                                                                                                                                                                                                                                                                                                                         |
| [drizzle](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle)           | Migrations (`migrations/`, one folder per migration)                                                                                                                                                                                                                                                                                                                                                                   |
| [test-support](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/test-support) | Test helpers: temporary PostgreSQL database, test Redis, image fixtures                                                                                                                                                                                                                                                                                                                                                |
| [scripts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/scripts)           | Utility scripts, including `send-test-email.ts`                                                                                                                                                                                                                                                                                                                                                                        |

### Directory tree

Tests (`*.spec.ts`, `*.test.ts`) live next to the code and are not shown in the tree.

```text
packages/backend/src/
├── index.ts                  # entry point: server start, graceful shutdown
├── sentry-bootstrap.ts       # Sentry initialization before the rest of the imports
├── app/                      # application logic (your code)
│   ├── features/             # one folder per domain: repository, transformer, service,
│   │                         #   controller, routes.ts (schemas next to the route), jobs.ts, tests
│   │   ├── health/           #   ping, ready (liveness and readiness probes)
│   │   └── account/  admin/  auth/  avatar/  llm-usage/  main/  mfa/  notifications/
│   │       oauth/  prompts/  push-subscriptions/  support/
│   ├── routes/               # route tables
│   │   ├── http-routes.ts    #   HTTP: collects the routes.ts of the features
│   │   ├── ws-routes.ts      #   WebSocket events
│   │   └── contract-schemas/ #   the schema registry of the WS routes (until Ф2 step 4)
│   ├── routing/              # contract-route.ts (defineRoute, authenticatedGroup), contract-registry.ts,
│   │                         #   define-ws-route.ts; define-raw-route.ts — tests only
│   ├── middlewares/          # kernel.ts (registry), csrf-guard, admin-guard, ws-admin-guard
│   ├── controllers/          # what is not a feature's
│   │   ├── ws/               #   admin-ws-controller, support-controller
│   │   └── shared/           #   controller-error.ts, require-user-id.ts
│   ├── services/             # what several features share
│   │   ├── auth/             #   sessions, throttle, one-time tokens, SMS providers, MFA helpers
│   │   ├── user/             #   roles
│   │   ├── admin/            #   the admin WS channel (the HTTP admin area: features/admin)
│   │   ├── ai/               #   providers (adapters/: OpenAI, xAI, Mistral), token accounting
│   │   ├── audit/            #   the audit log and its retention
│   │   ├── notifications/    #   mail
│   │   ├── communication/    #   broadcast, who is online, WS presence
│   │   ├── observability/    #   sentry-service
│   │   ├── actions/          #   ToolDefinition — description of tools for AI
│   │   └── shared/           #   errors, result helpers, session access
│   ├── repositories/         # the shared repositories (Drizzle); a feature's own sit in its folder
│   │   ├── auth/  user/  ai/  audit/  communication/
│   │   └── index.ts
│   ├── transformers/         # the shared transformers (user)
│   ├── validate/             # request validation
│   │   ├── adapters/         #   arktype-adapter
│   │   ├── checkers/         #   cookie, header, parameter
│   │   └── errors/           #   validation-error.ts
│   ├── websocket/            # connection registry, coordinator, WS session authorization
│   ├── state/                # state.ts — shared process state (listenSocket)
│   └── start/                # index.ts, validate-runtime-config.ts — config check at startup
├── config/                   # one module per subsystem: app, auth, cors, csp, csrf, database,
│                             #   redis, session, mail, disk, push, ai, oauth, sentry, rate-limit…
├── vendor/                   # the template's infrastructure core, usually not changed
│   ├── start/                #   server.ts, router.ts, static-server.ts, validators.ts
│   ├── utils/                #   context, env, helpers, middlewares, network, rate-limit,
│   │                         #   routing, session, storage (S3), tooling, validation, logger.ts
│   ├── contracts/            #   validator.ts — validator interface
│   ├── constants/            #   shared constants, mime-types
│   └── types/                #   types.d.ts
├── database/                 # db.ts, redis.ts, schema.ts (tables), relations.ts
├── drizzle/
│   └── migrations/           # generated by drizzle-kit, one folder per migration
├── db/                       # create-database.ts, seed.ts, seed/
├── scripts/                  # utility scripts (send-test-email.ts)
└── test-support/             # temporary DB, test Redis, fixtures
```

A new domain is added the same way every time: a folder `features/<name>/` with its repository, transformer, service, controller and `routes.ts`, and a line in `routes/http-routes.ts`. Step by step: [Adding a feature](/en/backend/adding-a-feature).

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
