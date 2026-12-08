---
sidebar:
    group: backend
    order: 30
    label: Architecture
---

# Backend architecture

The backend (`packages/backend`) is a TypeScript server on uWebSockets.js with no third-party web framework. The code is split into two parts: `src/vendor/` is the actual "framework core" (HTTP/WS server, router, request body reading, rate limit, sessions, logger), and `src/app/` is the application code (routes, controllers, services, repositories, transformers, middleware). The contracts between the backend and the frontend (validation schemas, response types, enums) live in the `shared` workspace package.

## vendor/ and app/ split

| Directory                                                 | Purpose                                                                                                                                                             | Examples                                                                                                                                                                                                                                                                                                 |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vendor/start/`                                           | Starting the uWS server, registering routes                                                                                                                         | [server.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/server.ts), [router.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/router.ts)                                                                             |
| `vendor/utils/network/`                                   | Reading headers/body, WS handlers                                                                                                                                   | [http-request-handlers.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/network/http-request-handlers.ts), [ws-handlers.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/network/ws-handlers.ts)                     |
| `vendor/utils/routing/`                                   | WS event dispatcher                                                                                                                                                 | [ws-api-dispatcher.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/routing/ws-api-dispatcher.ts)                                                                                                                                                              |
| `vendor/utils/middlewares/`                               | Running the middleware chain, base guards                                                                                                                           | [execute-httpMiddlewares.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/middlewares/core/execute-httpMiddlewares.ts), [auth-guard.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/middlewares/core/auth-guard.ts) |
| `vendor/utils/validation/`                                | Route payload and query validation, `getTypedPayload`                                                                                                               | [validation/](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/vendor/utils/validation)                                                                                                                                                                                         |
| `vendor/utils/rate-limit/`                                | HTTP, WS and upgrade limits (in-memory and Redis)                                                                                                                   | [rate-limit/](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/vendor/utils/rate-limit)                                                                                                                                                                                         |
| `vendor/utils/session/`                                   | Sessions in Redis, cookie signing, CSRF token                                                                                                                       | [session/](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/vendor/utils/session)                                                                                                                                                                                               |
| `vendor/utils/storage/`                                   | File storage (S3)                                                                                                                                                   | [storage/](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/vendor/utils/storage)                                                                                                                                                                                               |
| `vendor/utils/` (other)                                   | `context`, `env`, `helpers`, `tooling` (schema serialization for docs), logger                                                                                      | [utils/](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/vendor/utils)                                                                                                                                                                                                         |
| `vendor/contracts/`, `vendor/types/`, `vendor/constants/` | The `Validator<T>` contract ([ADR 0001](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0001-validator-abstraction.md)), shared core types, constants | [contracts/](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/vendor/contracts), [types/](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/vendor/types)                                                                                               |
| `app/routes/`                                             | HTTP and WS route declarations                                                                                                                                      | [http-routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/routes/http-routes.ts), [ws-routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/routes/ws-routes.ts)                                                                 |
| `app/middlewares/`                                        | Middleware registry by name                                                                                                                                         | [kernel.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/middlewares/kernel.ts)                                                                                                                                                                                         |
| `app/controllers/`                                        | WS controllers and the helpers every controller shares (HTTP controllers live in their feature)                                                                     | [controller-error.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/controllers/shared/controller-error.ts)                                                                                                                                                              |
| `app/services/`                                           | Business logic, returns a `Result` from `better-result`                                                                                                             | [audit-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/services/audit/audit-service.ts)                                                                                                                                                                        |
| `app/repositories/`                                       | DB access via Drizzle                                                                                                                                               | [user-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/repositories/user/user-repository.ts)                                                                                                                                                                 |
| `app/transformers/`                                       | Serializing DB rows into public DTOs                                                                                                                                | [user-transformer.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/transformers/user-transformer.ts)                                                                                                                                                                    |
| `app/state/`                                              | In-memory process state (including `listenSocket`)                                                                                                                  | [state.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/state/state.ts)                                                                                                                                                                                                 |
| `app/websocket/`                                          | WS application logic: authentication, connection registry, presence                                                                                                 | [ws-coordinator.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/websocket/ws-coordinator.ts), [ws-session-auth.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/websocket/ws-session-auth.ts)                                         |
| `app/start/`                                              | Startup initialization: registering WS hooks and the validator                                                                                                      | [index.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/start/index.ts)                                                                                                                                                                                                 |

For WS, the core does not import application business logic directly: `app/start/index.ts` registers hooks via `registerWsAppHooks` and `registerWsMessageValidator` from `ws-handlers.ts`. For HTTP, the core uses `app/middlewares/kernel.ts` (a middleware registry by string name) and the validators from `app/validate/`.

::: info
There is no separate `events/` directory in `packages/backend/src/app`. Realtime events are implemented through WebSocket routes (`ws-routes.ts`) and `broadcastToChannel` in [server.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/server.ts).
:::

## Layers

```mermaid
flowchart LR
  R["Route (app/features/*/routes.ts)"] --> M["Middleware (kernel.ts)"]
  M --> C["Controller"]
  C --> S["Service"]
  S --> Repo["Repository"]
  Repo --> DB[("PostgreSQL / Drizzle")]
  S --> T["Transformer"]
  Sh["shared: schemas, responses"] -.-> R
  Sh -.-> C
```

- **Route** is the object `defineRoute({ contract, schemas, handler, middlewares, rateLimit, description })` ([contract-route.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/routing/contract-route.ts)) in the `routes.ts` of a feature. The method and the path come from a contract in `shared/contracts`, the body, query and response schemas are named next to the route (see [Routing](/en/backend/routing#http-routes-defineroute)). Groups set `prefix`, shared `middlewares` and `rateLimit`; [`http-routes.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/routes/http-routes.ts) collects the routes of the features; `routesHandler` in [router.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/router.ts) flattens them into a list and adds `appConfig.pathPrefix` (`api` by default, the `API_PATH_PREFIX` variable).
- **Middleware** is a `(context, next)` function; if it did not call `next()`, the handler does not run (see [Middleware](/en/backend/middlewares)).
- **Controller** receives `HttpContext`, calls a service, and returns `respond(context, result, toBody)`, which maps a `Result` error to an HTTP response via `mapControllerError`.
- **Service** is the business logic, returns `Result.ok(...)` / `Result.err(...)`.
- **Repository** holds the Drizzle queries (see [/backend/database](/en/backend/database)).
- **Transformer** removes sensitive fields (`password`, `sessionToken`) and normalizes dates.

Import rules between layers are checked by [`layering.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/layering.spec.ts) (static analysis without loading modules, over the code that ships: tests and `src/test-support/**` are left out; one `ts.Program` over the backend `tsconfig.json`, imports read from the AST — `import`, `import type`, `export … from` and dynamic `import()` — and resolved with `ts.resolveModuleName`, so an `#app/...` alias and a relative path to the same file are checked alike):

- controllers, middleware (including `can:<permission>`) and `app/websocket` do not import repositories, even as types: data goes through services (`adminUserService`, `userRoleService`, etc.), types come from the service or `shared`;
- outside `app/repositories`, repositories are imported only through the `#app/repositories/index.js` barrel, and the barrel exports every `*-repository.ts` module by a runtime export (an `export type … from` line exports no value and does not count; the one exception is `auth/token-repository.ts`, the factory of the token repositories, whose interface alone is exported);
- repositories do not log: the decision "this is worth logging" is made by the service;
- services do not import `#database/db.js` and `#database/schema.js`; only repositories do;
- the backend runtime import graph (`src/**`, tests and `src/test-support/**` excluded, as in `tsconfig.build.json`) has no cycles; type-only imports (`import type`, `export type … from`) do not count, since they are erased; `import { type A }` does count, because under `verbatimModuleSyntax` it leaves an empty `import {}` that still loads the module. A known cycle may be listed in `KNOWN_CYCLES` in the test for a while, with a date and the feature that breaks it.

## Features (app/features/)

A domain moved into [`app/features/<name>/`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/notifications/index.ts) (the template simplification plan, Ф3) keeps all its layers in one folder; every HTTP route of the application lives in a feature, from `health` (`ping` and `ready`) to `auth`. A file's layer is its name: `*-repository.ts`, `*-service.ts`, `*-controller.ts`, `*-transformer.ts`, `routes.ts`, `jobs.ts` (scheduler jobs); the tests sit next to them. What several features share (the user repository, the auth session helpers, the audit log) stays in `app/services`, `app/repositories` and `app/transformers`, reached through their barrels; the WS controllers stay in `app/controllers/ws`.

- **A feature is entered through `index.ts`.** Code outside the feature folder imports only that; `index.ts` exports the services and their types, never the repositories, the controller, the transformer or the routes. `routes.ts` is imported by [`http-routes.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/routes/http-routes.ts) alone, and `jobs.ts` by the job registry [`scheduler/jobs/index.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/scheduler/jobs/index.ts) alone. `index.ts` stays light: a consumer loads everything it re-exports, and a test with `vi.resetModules()` loads it again each time (in feat-368 re-exporting one helper that imports `shared/responses` slowed `support-service.spec.ts` from 2 to 11 s). A helper only one consumer needs lives with that consumer.
- **The same layer rules:** a feature's controller, `routes.ts` and `jobs.ts` import no repository and no database module, repositories do not log, services do not touch `#database/*`, a transformer imports no service and no repository at run time. A feature's repositories are not in the `#app/repositories/index.js` barrel: the feature's services import them directly.
- **Layer order inside a feature:** layers import downwards only. A helper imports helpers; a repository, helpers and repositories; a transformer, also a repository's row type; a service, repositories, transformers and services; a controller, services; `routes.ts`, the controller; `jobs.ts` and `index.ts`, services. A service that imports a controller (even as a type) is an error.
- **A file without a role in its name is a helper** (texts, a policy, a pure function): it reaches no database module and no repository. A repository named off-convention (`notes-store.ts`) does not escape the rules; it fails here.
- `layering.spec.ts` checks all of it, with negative controls for an import that bypasses `index.ts`.
- Tests (`*.spec.ts`, `*.test.ts`) are left out of the graph: they may mock and import a feature's internal modules (`vi.mock` of a module applies through the re-export in `index.ts` too).

## Contracts in packages/shared

The `shared` package ([index.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/index.ts)) exports `schemas` (input schemas, e.g. `VerifyEmailInputSchema`), `responses` (response schemas, e.g. `InitResponseSchema`), `enums`, `errors`, `brands`, `utils`. A separate `shared/contracts` subpath holds the route contracts (method, path and types; no schemas at run time), which both the backend and the frontend import. The `routes.ts` of the backend features import the schemas as `shared/schemas` and `shared/responses`, and controllers import response types (`InitResponse`, `PingResponse`) from `shared`.

## End-to-end example: GET /api/main/init

1. **Route.** The `main` feature declares its group in [features/main/routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/main/routes.ts), and [http-routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/routes/http-routes.ts) only includes `mainRoutes`:

```ts
export const mainRoutes = authenticatedGroup({
    group: [
        defineAuthenticatedRoute({
            contract: contracts.init,
            schemas: { response: InitResponseSchema },
            handler: MainController.init,
            description: 'Initialize app state',
            allowInRecovery: true,
            sessionBootstrap: true,
        }),
        // ...
    ],
    description: 'Main routes',
    middlewares: ['session_web', 'csrf_guard'],
    prefix: 'main',
})
```

The contract `mainContracts.init` is `GET /main/init`; the route names its response schema `InitResponseSchema` itself ([Schemas next to the route](/en/backend/routing#schemas-next-to-the-route-and-the-authenticated-group)). `authenticatedGroup` adds `auth_guard` after the group's middlewares, so after `routesHandler` the URL becomes `api/main/init` and the middleware chain is `session_web → csrf_guard → auth_guard`.

2. **Middleware.** `executeMiddlewares` takes the functions from [kernel.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/middlewares/kernel.ts). `auth_guard` ([auth-guard.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/middlewares/core/auth-guard.ts)) sets `responseData.status = 401` when there is no authentication and does not call `next()`.
3. **Controller.** `MainController.init` ([main-controller.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/main/main-controller.ts)) gets `(context, userId)`, the id of the user the group authenticated, and calls `mainService.init(session.sessionInfo ?? null, userId)`; `respond` uses `mapControllerError` on error, otherwise it returns `{ status: "ok", ...result.value }`.
4. **Service.** `mainService.init` ([main-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/main/main-service.ts)) checks the session, loads the user via `userRepository.findById(userId)`, reads the profile through `accountService` (from `features/account/index.ts`), generates a WS token (`generateWsToken`) and returns the CSRF token, the user data, `wsUrl`, `wsToken` and the storage config.
5. **Repository.** `userRepository.findById` ([user-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/repositories/user/user-repository.ts)) reads the `users` row. This endpoint builds the user DTO manually in the service; the `userTransformer.serialize` transformer is used, for example, in [auth-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/auth/auth-service.ts) (see [Repositories](/en/backend/repositories)).
6. **Response.** The handler's return value is written to `responseData.payload` and serialized to JSON in `sendResponse` ([server.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/server.ts)). Details are on the ["Request lifecycle"](/en/backend/request-lifecycle) page.

The simplest route, `GET /api/ping` (`HealthController.ping` from [features/health/health-controller.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/health/health-controller.ts) → `{ status: "ok" }`), follows the same path, but without middleware, a service and the DB. To see how to add your own resource following these layers, see [/backend/adding-a-feature](/en/backend/adding-a-feature).
