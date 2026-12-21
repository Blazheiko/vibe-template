---
sidebar:
    group: backend
    order: 120
---

# Routing

Backend routes are described declaratively: HTTP in the `routes.ts` of each feature (`src/app/features/<name>/`), collected by [`src/app/http/http-routes.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/http-routes.ts), WebSocket in the `ws-routes.ts` of the features, collected by [`src/app/http/ws-routes.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/ws-routes.ts). At startup the router ([`src/vendor/start/router.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/router.ts)) expands the groups, joins the prefixes and middleware lists, and registers the routes in uWebSockets.js. The general path of a request is described on the [Request lifecycle](/en/backend/request-lifecycle) page, and the chain of checks before the handler on the [Middleware](/en/backend/middlewares) page.

## A route is the single source of truth

Everything the backend knows about an endpoint is written in three places that the compiler checks against each other: the **contract** in `shared` (method, path, the types of the body, query and response), the **schemas** in the backend (the ArkType schemas of that contract's body, query and response) and the **route object** (handler, middleware, limits). A route names its schemas in the route object itself, in the `routes.ts` of its feature. There is no separate file with access rights and no separate API description: everything is derived from these three places automatically.

| What                           | Where it comes from                                                                                                                            |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| URL and HTTP method            | the contract's `method` and `path` + `API_PATH_PREFIX`; the group prefix must be the start of `path`                                           |
| Who has access                 | `middlewares` of the route and all its groups                                                                                                  |
| Body and query validation      | the route's `body` and `query` schemas, its `queryAllowExtra`, `queryArrays` — at runtime                                                      |
| `payload` and `query` types    | TypeScript infers them from the same schemas into the `handler` signature — at compile time                                                    |
| Path parameters (`:id`)        | the router reads them from the contract's `path`                                                                                               |
| Accepted `Content-Type` values | `allowedContentTypes` (JSON only by default; only `multipart` for a multipart contract)                                                        |
| Request rate limit             | `rateLimit` of the route or group                                                                                                              |
| API documentation              | `GET /<prefix>/doc/routes` and the [API Playground](/en/playground/) serialize the same objects: URL, method, middleware, schemas, description |

So the rule is simple: **to change an endpoint's behavior, change its route, its contract or its schemas.** Add `auth_guard` and the route is closed, which is immediately visible in the playground. Change the route's body schema and the server-side validation, the `payload` type in the controller and the description in `/doc/routes` all change, and if the schema's input no longer matches the contract's body type, `pnpm typecheck` names the spot. A mismatch between "what the documentation says" and "what the server does" is impossible here, because the documentation is serialized from the same objects.

The schemas themselves live in the `shared` package, so they are the single source of truth for the shape of data between frontend and backend, while the route is the source of truth for how the contract is wired to the server. More in [Where types come from](/en/guide/how-backend-works#where-types-come-from-a-single-source-of-truth).

## HTTP routes: `defineRoute`

Every HTTP route of the application is declared through a **contract**, with its schemas next to it ([ADR 0005](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0005-route-contracts.md)). The route table has no other way to declare a route, and there is no schema registry. A contract is a method, a path under the API prefix and three types (body, query, response); at run time it is only `{ method, path }` (and `kind` for non-JSON), so the frontend imports it without schemas and without ArkType.

A route consists of three parts, plus the call on the client. The smallest one is `ping`, the liveness probe of [`app/features/health/`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/health/routes.ts):

```ts
// 1. packages/shared/src/contracts/main.ts — the contract
export const mainContracts = {
    ping: contract<undefined, undefined, PingResponse>()('get', '/ping'),
    // …
}

// 2. packages/backend/src/app/features/health/routes.ts — the schemas and the route
import { defineRoute } from '#app/http/contract-route.js'

export const healthRoutes: HttpRouteList = [
    defineRoute({
        contract: mainContracts.ping,
        schemas: { response: PingResponseSchema },
        handler: HealthController.ping,
        description: 'Ping',
    }),
    // …
]

// 3. packages/backend/src/app/http/http-routes.ts — the route table (outside every group)
export default [...healthRoutes /* , the routes of the other features */] satisfies HttpRouteList

// 4. a client: the call
callApi(mainContracts.ping)
```

- The **contract** is declared in [`packages/shared/src/contracts/`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/contracts/core.ts), one file per group: `contract<Body, Query, Response>()(method, path)`. The path is full, from the API prefix (`/push-subscriptions/:subscriptionId`), not relative to the group. Schema types are imported with `import type`, so the contract's JS contains no schema. The group is exported from [`contracts/index.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/contracts/index.ts) (the `shared/contracts` subpath). That is the layout of the template's existing features; a new feature (and the one `pnpm gen:resource` writes) declares its contract in `packages/shared/src/features/<name>/contract.ts`, its schemas in `schemas.ts` next to it, and imports them as `shared/features/<name>/contract` and `shared/features/<name>/schemas`, with no index to edit ([How to add a feature](/en/backend/adding-a-feature)).
- The route **schemas** are named next to it: [`defineRoute({ contract, schemas: { body?, query?, response }, handler })`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/contract-route.ts) checks them against the contract's types in that call (`EntryCheck` of [contract-types.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/contract-types.ts)): the input of the `body` schema equals the body type, the contract's query type equals [`QueryInputOf`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/schemas/query/types.ts) of the `query` schema (the same keys and optionality, values as a client sends them: a parsed number as a number or a string, a date as a string), the success branches of the `response` schema equal the response type. Structurally equal types count as the same (an intersection and the flat object, a `readonly` and a mutable property), while `any` on either side never does, so a schema or a contract that lost its type does not pass silently. The body schema of another route, a missing or extra schema, another response schema is a `pnpm typecheck` error with the reason in `__contractMismatch`; so is a WS contract passed to `defineRoute` (at start: `Route contract <key> is a WS contract: declare it with defineWsRoute`). The routes live in the backend, so the schemas never reach the frontend bundle.
- **`defineRoute`** takes `method` and `url` from the contract and `validator`, `queryValidator` and `ResponseSchema` from `schemas`: it wraps the body schema in `defaultValidator` and applies the extra-keys policy to the query schema. The route does not write these fields. The handler's `payload` and `query` types are the outputs (`infer`) of the schemas, and `httpData.params` are the path parameters of the contract (`PathParams`). A controller method declared on its own takes them from the contract: `HttpContext<Payload, Query, ParamsOf<typeof contracts.get>>` ([`ParamsOf`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/contract-types.ts)); a `:name` segment renamed in the contract is a compile error in the controller. The result type is `RouteItem` from [`vendor/types/types.d.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/types/types.d.ts).
- The routes of a feature are its `routes.ts` in [`app/features/<name>/`](/en/backend/architecture#features-app-features); [`http-routes.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/http-routes.ts) only collects them into the route table, and it is the one module outside a feature that may import a `routes.ts` (`layering.spec.ts`). Two contracts with one `<method> <path>`, or a contract with no route or two, fail `route-contracts.spec.ts`.
- Middlewares, limits, `allowedContentTypes`, `maxBodySize` and the route's group stay backend configuration: the contract says nothing about them. The route sits in the group whose prefix is the start of the contract's path; otherwise the server does not start (`Route contract /… is declared in the route group "/…"`).
- On the frontend, [`callApi(contract, { params, query, body }, options)`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/api-client.ts) calls the contract's route on top of the existing transport (CSRF, the session gate; `options` are `signal`, `csrfRecovery`, `sessionAfter`). A wrong body, path parameter or query key, or a missing query that has a required key, is a compile error. The ESLint rules in [`packages/frontend/eslint.config.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/eslint.config.ts) keep the client from being bypassed: the default import of `base-api` under any name, with or without an extension (`./base-api.ts`), and an `import()` of the module is allowed only in `utils/api-client.ts`, and `fetch` (also `window.`/`globalThis.`/`self.fetch`) only in the transport `base-api.ts` and the service worker. The transport itself calls `main/init` directly (`callApi` waits for that session refresh), but takes the path and the method from `mainContracts.init`. [`api-bypass-lint.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/__tests__/api-bypass-lint.spec.ts) checks the rules.
- `pnpm check:bundle-graph` (part of `make check`) checks on the module graph of the production build that no schema and no ArkType got into the frontend bundle.

### Multipart and navigation routes

- `multipartContract<Fields, Response>()('post', path, ['file-name'])` is a body of text fields and files. The list of file fields is the single source: the body type is derived from it, and `/doc/routes` and OpenAPI show it (`files`). A file is required unless listed as `{ name: 'name', optional: true }`. The route's `body` schema describes the **fields**; the files are read from `httpData.files`. `defineRoute` sets `allowedContentTypes: ['multipart']` itself, and `maxBodySize` stays a setting of the route. On the frontend, `callApi(avatarContracts.upload, { body: { fields: {}, files: { avatar: blob } } })` builds a `FormData` and sends it through `baseApi.upload` with the same CSRF token and session gate. An example from [`features/avatar/routes.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/avatar/routes.ts):

<!-- snippet: packages/backend/src/app/features/avatar/routes.ts -->

```ts
defineAuthenticatedRoute({
    contract: avatarContracts.upload,
    schemas: { body: EmptyFormInputSchema, response: UploadAvatarResponseSchema },
    handler: AvatarController.uploadAvatar,
    maxBodySize: multipartBodyLimit(AVATAR_MAX_FILE_BYTES),
    signedInBeforeBody: true,
    description: 'Upload user avatar',
}),
```

- `navigationContract<Query, Response>()(path)` is a GET the browser does not fetch but opens: the OAuth redirect (`/auth/oauth/:provider/redirect`, `callback`) or a file (`/support/screenshot/:articleId` for an `<img>`). `callApi` does not take such a contract; [`contractUrl(contract, { params, query })`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/api-client.ts) builds its URL.

### A route without a contract: tests only

The helper that builds a route from schemas without a contract is called `defineRawRoute` and lives in [`src/vendor/routing/define-raw-route.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/define-raw-route.ts). It takes `url`, `method`, `validator`, `queryValidator` and `ResponseSchema` directly and is needed only by the tests of the HTTP machinery (body methods, limits, validation, cache in `src/vendor/start/*.spec.ts`), which build routes of their own.

- The `no-restricted-imports` ESLint rule in the root [`eslint.config.ts`](https://github.com/Blazheiko/vibe-template/blob/main/eslint.config.ts) forbids importing `#vendor/routing/define-raw-route.js` in `packages/backend/src` outside `*.spec.ts`/`*.test.ts`.
- The test [`route-contracts.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/route-contracts.spec.ts) walks the whole `http-routes.ts` table and fails if a route has no contract, no response schema or, for `post`/`put`/`patch`, no body schema; if a route does not name its schemas next to it; if a contract of `shared/contracts` or of a `shared/src/features/*/contract.ts` does not have exactly one route; if two routes share a method and path. The same for the `ws-routes.ts` table (every WS contract has exactly one WS route, no two events coincide).

### Schemas next to the route and the authenticated group

Every HTTP route of the application has this form: the routes of every feature of `app/features/`, the `auth` group that `http-routes.ts` assembles from the routes of `auth` and `mfa`, and `ping` and `ready` of `features/health` ([ADR 0005, addenda 2026-12-07 and 2026-12-08](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0005-route-contracts.md)). The WS routes ([ADR 0006, addendum 2026-12-08](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0006-websocket-contracts.md)) are declared the same way, `defineWsRoute({ contract, schemas, handler })`. There is no global schema registry, for HTTP or WS.

[`app/http/contract-route.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/contract-route.ts) declares a contract route with its schemas in the same call (the assembly of the route from the contract and the schemas is the core's, [`vendor/routing/assemble-route.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/assemble-route.ts); `app/` keeps the middleware names, the `auth_guard` → `can:*` order and the `AppError` mapping); a route for the signed-in user is declared like this:

<!-- snippet: packages/backend/src/app/features/notifications/routes.ts -->

```ts
// packages/backend/src/app/features/notifications/routes.ts
export const notificationRoutes = authenticatedGroup({
    group: [
        defineAuthenticatedRoute({
            contract: notificationContracts.readAll,
            schemas: {
                body: ReadAllNotificationsInputSchema,
                response: ReadAllNotificationsResponseSchema,
            },
            handler: fromResult(NotificationController.readAll),
        }),
    ],
    middlewares: ['session_web', 'csrf_guard'],
    prefix: 'notifications',
})
```

- `schemas` are checked against the contract's types (`EntryCheck`, the same check `defineWsRoute` makes): a mismatch is a `pnpm typecheck` error.
- The handler returns what the response schema accepts, for any contract (`ok | unavailable`, a redirect).
- `fromResult(handler)` is an adapter for routes whose success answers carry `status: 'success'`: the handler returns an `AppResult` of the value without `status`, an error becomes the canonical answer (`mapControllerError`), a value becomes the body, and `status: 'success'` is set after the value's fields. A controller declares its result as `AppResult<SuccessValue<SomeResponse>>`.
- `defineAuthenticatedRoute` passes `userId: UserId` to the handler as its second argument. Such a route is placed only in an `authenticatedGroup`. Middleware order: the group's (`session_web` and `csrf_guard`, explicit; nothing else runs before authentication), `auth_guard`, the group's permissions (`permissions: ['kb.read']` → `can:kb.read`), the route's middlewares. An anonymous request gets 401, never 403. The handler wrapper itself answers 401 without a user, even with `auth_guard` removed from the chain. Outside `authenticatedGroup` such a route does not compile, except through `signedInRoute`.
- `signedInRoute(defineAuthenticatedRoute({ … }))` places such a route in a group that also serves anonymous routes (the step-up routes of `features/mfa` and the routes for the signed-in user of `features/auth` in the `auth` group): `auth_guard` becomes its first own middleware, so the chain is the group's middlewares, `auth_guard`, the route's others, as in an `authenticatedGroup`, and the handler gets the `userId` the same way. `signedInRoute` does not see its group, so it cannot refuse one that runs something other than `session_web` / `csrf_guard` before authentication; [`route-access.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/route-access.spec.ts) checks the whole table instead: on every route with `auth_guard`, only `session_web` and `csrf_guard` run before it ([ADR 0005, addendum 2026-12-08](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0005-route-contracts.md)). A new feature still puts its protected routes in an `authenticatedGroup`.
- `defineRoute` from the same module does the same for a route without authentication.
- Handlers are arrow functions of the controller, without `.bind`.
- A route takes its schemas from one place: `route-contracts.spec.ts` names a contract route assembled by hand, without schemas next to it (HTTP or WS).

## All route fields

The fields `defineRoute` takes. The type is `RouteConfig` in [`vendor/types/types.d.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/types/types.d.ts) without the fields the contract and the schemas provide.

### Required

| Field      | Type                                                                    | What it does                                                                                                                                                                                                                                                                     |
| ---------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `contract` | a contract from `shared/contracts` or `shared/features/<name>/contract` | Gives the route its method and path, and the types its `schemas` are checked against. The `:name` segments of the path become parameters: the router collects them into `parametersKey`, and the values arrive in `httpData.params` (`/:provider/callback` → `params.provider`). |
| `schemas`  | `{ body?, query?, response }`                                           | The runtime schemas of the contract, checked against its types; `body` and `query` exactly when the contract has them.                                                                                                                                                           |
| `handler`  | `(context) => Payload \| Promise<Payload>`                              | A controller method: an arrow property of a feature's controller. The type of `context.httpData.payload` is inferred from the route's `body` schema, the type of `context.httpData.query` from the `query` schema. The returned value becomes the response body.                 |

### What the contract and the schemas provide

These fields exist in `RouteConfig`, but you **do not write them** in `defineRoute`: `defineRoute` fills them in itself, and TypeScript does not accept them in the route.

| Field            | From                              | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------- | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `url`            | the contract's `path`             | The full path under the API prefix; the group prefix must be its start. Slashes at the edges are normalized.                                                                                                                                                                                                                                                                                                                                                      |
| `method`         | the contract's `method`           | `'get' \| 'post' \| 'put' \| 'patch' \| 'delete'`. `delete` is converted internally to `del` (the name uWebSockets.js uses). Whether the body is read depends on the method — see [below](#methods-and-request-body).                                                                                                                                                                                                                                             |
| `validator`      | the route's `body` schema         | The body schema from `shared/schemas`, wrapped in `defaultValidator`. Only for `post`/`put`/`patch`: `get`/`delete` contracts declare the body as `undefined`, and a `get`/`delete` route with a body schema stops startup. Invalid body → `422`.                                                                                                                                                                                                                 |
| `queryValidator` | the route's `query` schema        | The query string schema with the extra-keys policy (see `queryAllowExtra`). If the contract has no query, `httpData.query === null`, and reading any field is a TypeScript error. Query is validated before the body is read.                                                                                                                                                                                                                                     |
| `ResponseSchema` | the route's `response` schema     | The response schema from `shared/responses`. It ends up in `/doc/routes` (`outputSchema`) and in the playground, and at runtime it works as an allow-list: a mismatch is `500`, extra fields are `500` in `strict` and are stripped in `log` (`RESPONSE_VALIDATION_CONTRACT`, see [Response validation](/en/backend/response-validation)). TypeScript checks the handler's result type against this schema — see [Handler response type](#handler-response-type). |
| `contractPath`   | the contract's `path`             | Internal: the router checks the group prefix against it, and `route-contracts.spec.ts` matches routes to contracts by it.                                                                                                                                                                                                                                                                                                                                         |
| `multipartFiles` | the files of a multipart contract | The names of the file fields and whether each is required; only `/doc/routes` and OpenAPI read them, the handler takes the files from `httpData.files`.                                                                                                                                                                                                                                                                                                           |

### Request

| Field                 | Type                            | Default               | What it does                                                                                                                                                                                                                                                                                                                                                        |
| --------------------- | ------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `queryAllowExtra`     | `boolean`                       | `false`               | `false` — strict: an undeclared key → `422` (`onUndeclaredKey('reject')`). `true` — extra keys are let through, but **removed** and never reach the controller. Needed when the query is built by a third-party system (OAuth callback).                                                                                                                            |
| `queryArrays`         | `readonly (keyof QueryOf<C>)[]` | `[]`                  | Keys of the contract's query that may repeat (`?tag=a&tag=b`). They are collected into `string[]` via `getAll`. Any other key that appears twice → `422`. A key the contract's query does not have is a `tsc` error.                                                                                                                                                |
| `allowedContentTypes` | `BodyKind[]`                    | `['json']`            | Which body types the route accepts: `json`, `multipart`, `urlencoded`, `text`, `octet`, `other`. Any other `Content-Type` → `415`. The body size limit depends on the type too (`MAX_JSON_BODY_SIZE`, `MAX_MULTIPART_BODY_SIZE`, etc., see [Request lifecycle](/en/backend/request-lifecycle)). For a multipart contract `defineRoute` sets `['multipart']` itself. |
| `maxBodySize`         | `number`                        | the body type's limit | The route's own body size limit in bytes. The avatar and knowledge base screenshot uploads set it via `multipartBodyLimit(...)` from [`upload-limits.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/http/upload-limits.ts).                                                                                              |

### Access and limits

| Field         | Type                                        | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `middlewares` | `readonly HttpMiddlewareName[]`             | Names of middleware from `kernel.ts` that run before the handler. Added **after** the group middleware. The type is the keys of the HTTP map (`session_web`, `csrf_guard`, `auth_guard`, `can:<permission>`), in a WS route `WsMiddlewareName` (`ws_can:<permission>`): a typo, a permission outside the catalog or a middleware of the other transport is a `tsc` error. At runtime an unknown name is still a `No middleware <name>` error. See [Middleware](/en/backend/middlewares). |
| `rateLimit`   | `{ windowMs: number, maxRequests: number }` | Request limit from one IP for this route per `windowMs` ms window. Exceeding it → `429`. If not set, the `rateLimit` of the nearest group applies. Checked before the body is read.                                                                                                                                                                                                                                                                                                      |

### Session

| Field                | Type      | What it does                                                                                                                                                                                                                                                                                                                             |
| -------------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `allowInRecovery`    | `boolean` | A [recovery session](/en/backend/mfa) (signed in with a recovery code) may use the route. On any other route behind `session_web` such a session gets 403 `recovery_session` (`recoveryGate` in [session-web.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/middlewares/ws/session-web.ts)). |
| `sessionBootstrap`   | `boolean` | The route through which the client learns its session and CSRF token (`main/init`). A request with a stored session that no longer opens gets an anonymous cookie only from such a route ([Authentication](/en/backend/auth)).                                                                                                           |
| `signedInBeforeBody` | `boolean` | The body is read only when the request carries the cookie of a signed-in session; otherwise 401 before the body is read. For large uploads behind `auth_guard` (the avatar), see [Request lifecycle](/en/backend/request-lifecycle#request-body-types-and-limits).                                                                       |

### Documentation

| Field           | Type                | What it does                                                                                                                                                                                               |
| --------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `description`   | `string`            | Short description for `/doc/routes` and the playground.                                                                                                                                                    |
| `successStatus` | `201 \| 202 \| 302` | The success status when the handler sets one other than 200 (`responseData.status`); `/doc/routes` and OpenAPI list it in place of 200, a `302` with its `Location` header. The recipe is below the table. |

**A success status other than 200** (`201` created, `202` accepted, `302` redirect) takes two steps:

1. the handler sets it itself: `context.responseData.status = 201` (for a `302`, also `context.responseData.setHeader('Location', url)`);
2. the route declares the same `successStatus: 201`, and `/doc/routes` and OpenAPI list it in place of 200.

There is no table to keep: [`success-status.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/success-status.spec.ts) records every route of the table with its handler and fails when a handler sets a status its route does not declare, when a declared status is not set by its handler, or when the OpenAPI operation does not list it in place of 200. The spec sees only a status the handler assigns as a literal in its own body (`responseData.status = 201`): one set through a helper (like `redirectToError` of the OAuth controller), a variable or a constant is not checked, so set it in the handler. A handler that returns `null` answers `204 No Content` ([Response without data](/en/backend/request-lifecycle#response-without-data)); there is no `successStatus` for it, and OpenAPI describes such a route with `200`.

### Internal fields

These fields exist in the `RouteConfig` type, but **you do not set them by hand**:

| Field            | Who fills it in                                                           |
| ---------------- | ------------------------------------------------------------------------- |
| `parametersKey`  | the router — the list of `:param` names from the path                     |
| `groupRateLimit` | the router — the group limit inherited by the route                       |
| `requestBody`    | nobody: the field stays in the type, the router and server do not read it |

## Handler response type

[`defineRoute`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/contract-route.ts) and [`defineWsRoute`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/contract-route.ts) require the handler to return the response schema's **input** type (`inferIn`) or a `Promise` of it ([route-response.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/route-response.ts)). That is the `response` schema of the route's `schemas`, HTTP or WS. This is the same value that [response validation](/en/backend/response-validation) feeds into the schema at runtime. A mismatch is a `tsc` error on the route's `handler:` line, on all routes and not only the ones that get called, and also for responses without runtime validation (3xx, 204, 205).

Without a response schema (possible only in `defineRawRoute` / `defineRawWsRoute` in tests) the handler returns any `Payload`.

Limits:

- **Keep the controller's result annotation** (`Promise<XxxResponse>` or `as const`). Without it `return { status: 'success' }` is inferred as `{ status: string }` and fails the check. This also applies to an inline handler directly in `defineRoute`: TypeScript widens the literal when the contextual type is generic.
- The schema must be of the exact `Type`. For `Type | undefined` (for example, from a conditional expression) there is no check.
- TypeScript allows extra fields (structural typing). They are cut off by the runtime validation: `500` in `strict`, stripping in `log` ([Response validation](/en/backend/response-validation)).
- A schema whose input is not a `Payload` (for example, a top-level array) accepts no result at all.
- Redirect schemas (`{ status: 'redirect' }`, OAuth `redirect`/`callback`) are checked only by TypeScript: 3xx responses are not validated at runtime.
- The handler's parameter is checked contravariantly: a controller that needs more than the route gives (a body field the schema does not have, a typed `payload` on a route without a body) is a `tsc` error on the `handler:` line.

This is what the error looks like when the controller's type is wider than the schema (shortened):

```text
src/app/http/http-routes.ts(290,17): error TS2322: Type '(context: HttpContext<...>) =>
  Promise<{ status: string; message: string; sent?: number; failed?: number; }>' is not
  assignable to type '(context: HttpContext<...>) => { status: "error"; code: ...; } | { ...; }
  | Promise<...>'.
  ...
          Types of property 'status' are incompatible.
            Type 'string' is not assignable to type '"success"'.
```

It is best to read from the end: the last lines name the field that did not match. The union with `CanonicalErrorResponseSchema` in the middle of the message is expanded in full.

## Methods and request body

| Method                      | Body is read | Body schema (`body` of `schemas`, `validator`)                         |
| --------------------------- | ------------ | ---------------------------------------------------------------------- |
| `post`, `put`, `patch`      | yes          | allowed; required for a route of the table (`route-contracts.spec.ts`) |
| `get`, `delete` (`del`)     | no           | forbidden: a startup error (and a type error in `defineRawRoute`)      |
| WS routes (`defineWsRoute`) | —            | allowed (the message payload)                                          |

- Use `patch` for partial updates.
- `DELETE` does not read the body: per [RFC 9110 §9.3.5](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.3.5) the content of a `DELETE` has no generally defined semantics, and some proxies drop it. Pass the identifier via a `:param` in the contract's path (`'/notes/:id'`), and any extra data via the contract's query and the route's `query` schema.
- The startup check is done by `routesHandler` ([router.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/router.ts)): a `get`/`delete` route with `validator`, declared bypassing the types, stops startup with the error `Route DELETE … declares a body validator…`. The method sets are in [body-methods.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/body-methods.ts).
- For how a request without `Content-Type` is handled, see [Request lifecycle](/en/backend/request-lifecycle#request-without-content-type).

## Groups and prefixes

Routes are combined into groups `{ group, prefix, middlewares, rateLimit, description }` (type `groupRouteItem`):

| Field         | Required | What it does                                                                                         |
| ------------- | -------- | ---------------------------------------------------------------------------------------------------- |
| `group`       | yes      | an array of routes **or nested groups**                                                              |
| `prefix`      | yes      | a path segment the contract paths of all routes in the group must start with                         |
| `middlewares` | no       | middleware for all routes in the group; run before the route's own middleware                        |
| `rateLimit`   | no       | limit for every route in the group if the route has none of its own; also passed on to nested groups |
| `description` | no       | group description                                                                                    |

A list item can be a group: `{ group: [...], prefix, middlewares, rateLimit, description }`.

A group for the signed-in user is built by `authenticatedGroup` ([contract-route.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/contract-route.ts)). It takes the same fields, except that `middlewares` is only `session_web` and `csrf_guard`, plus one more field, `permissions`: the permissions checked for every route of the group. `authenticatedGroup` itself adds `auth_guard` to `middlewares`, followed by `can:<permission>` for each permission. An example is the first group of the `admin` feature ([features/admin/routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/admin/routes.ts)):

```ts
<!--@include: ../../../packages/backend/src/app/features/admin/routes.ts#users-read-group-->
```

The middleware chain of these routes is `session_web → csrf_guard → auth_guard → can:users.read`. Admin routes with different permissions are separate groups with the same `prefix`: `can:<permission>` sits on the group ([Roles and capabilities](/en/reference/roles-capabilities#how-to-add-a-role-or-a-permission)).

Merge rules (see `router.ts`):

- the route's path is the `path` of its contract, already with the group prefix: the router does not add the prefix but checks that `path` starts with it (`/account/profile` in the `account` group). The global prefix `appConfig.pathPrefix` from the env variable `API_PATH_PREFIX` (default `api`, [`src/config/app.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/app.ts)) is added to all of it. So the contract `/auth/logout` in the `auth` group becomes `/api/auth/logout`;
- group middleware goes **before** the route's middleware (`middlewares.concat(route.middlewares)`);
- the route's `rateLimit` takes priority over the group's `rateLimit` (`route.rateLimit ?? groupRateLimit`). The counter is kept separately for each route (key IP + method + URL, so `GET` and `POST` of one URL are counted apart), so the group limit applies to each of its routes separately, not to the group as a whole. On top of this, all API requests from an IP are restricted by the global L1, see [Request rate limiting](/en/backend/security#rate-limiting).

A group's set of middleware determines who its routes are for: a group with `session_web` and `csrf_guard` serves the SPA, a group without them serves external API clients. A route cannot turn off its group's middleware, so an API route is not placed in a web group. See [Web routes and public API](/en/backend/web-and-api-routes).

In the repository, for example, the `auth` group has a limit of `{ windowMs: 60_000, maxRequests: 10 }`, and individual routes inside have a stricter `maxRequests: 3`. The limit is checked before the request body is read ([`src/vendor/start/server.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/server.ts)).

## WebSocket routes: `defineWsRoute`

WS routes are declared through **WS contracts** ([ADR 0006](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0006-websocket-contracts.md)), the same mechanism as for HTTP: a `wsContract<Payload, Response>()(event)` contract in [`shared/src/contracts/ws.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/contracts/ws.ts), and `defineWsRoute({ contract, schemas: { body?, response }, handler, … })` from [`#app/http/contract-route.js`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/contract-route.ts) in the feature's `ws-routes.ts` (for example, [features/support/ws-routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/ws-routes.ts)). The schemas are checked against the contract by the same `EntryCheck` as for HTTP; a WS contract has no query. [`app/http/ws-routes.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/ws-routes.ts) only registers the routes of the features. The contract path is the event under the API prefix (`/support/support_chat` → event `api/support/support_chat`); groups give `prefix`, middlewares and `rateLimit`. There is a single socket endpoint: `/${pathPrefix}/websocket`. The event dispatcher is [`src/vendor/routing/ws-api-dispatcher.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/ws-api-dispatcher.ts).

<!-- snippet: packages/backend/src/app/features/support/ws-routes.ts -->

```ts
{
    group: [
        // …
        defineWsRoute({
            contract: supportWsContracts.chat,
            schemas: { body: SupportChatInputSchema, response: SupportChatResponseSchema },
            handler: SupportWsController.chat,
            description: 'Send a message to the support agent',
        }),
    ],
    prefix: 'support',
    description: 'Support agent routes',
    rateLimit: { windowMs: 60_000, maxRequests: 60 },
},
```

The frontend sends the request through `callWs(contract, payload)` ([`utils/ws-client.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/ws-client.ts)). Step by step: [How to add a WS route](/en/backend/websocket#how-to-add-a-ws-route).

## Route introspection and API Playground

`GET /<prefix>/doc/routes` serves the route map of the core: the HTTP and WS routes with their URL, method, middleware, limits and schemas. The [API Playground](/en/playground/) reads it. The route is on only when asked for, and only locally or on a dev server.

### When the route exists

One rule, [`docRoutesPolicy`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/doc-routes-policy.ts), decides both the registration and the start check ([`validate-runtime-config.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/start/validate-runtime-config.ts)):

| `DOC_PAGE`       | Environment                                                                                                                                | Result                                                                                        |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| unset or `false` | any                                                                                                                                        | no route (`404`), a normal start                                                              |
| `true`           | `APP_ENV` explicitly `local`, `development` or `dev` (any case, trimmed), not production-like                                              | the route exists; the start logs the warning `/doc/routes is enabled … served at HOST:PORT/…` |
| `true`           | anything else: `APP_ENV` missing or empty (even with `NODE_ENV=development`), `staging`, `test`, `production`, or `APP_IS_PRODUCTION=true` | the backend **does not start**: `DOC_PAGE=true is not allowed in …`                           |

`SERVE_STATIC` plays no part. `DOC_PAGE=false` is the default both in the code and in [`.env.example`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/.env.example), so `make dev` with `HOST=0.0.0.0` does not open the route map. `make dev-doc-routes` passes `DOC_PAGE=true` itself. To also not depend on `APP_ENV` in `.env` and let `POST` requests from the [API Playground](/en/playground/) through CSRF, start the backend like this (shell variables win over `.env`):

```bash
APP_ENV=local DOC_PAGE=true CSRF_ALLOWED_ORIGINS=http://localhost:5173,http://localhost:5174 make dev-backend
```

The route spends the same L1 request budget as the other API paths and answers with the same security headers. It sets no CORS headers: the playground reaches it through a same-origin proxy (the Vite dev server).

::: warning A dev server reachable from the internet
The route map shows the whole API: URLs, middleware, schemas, limits. The core has no token for it: on a public dev server the reverse proxy restricts `/<prefix>/doc/routes` (basic auth or an IP allowlist in Caddy / Dokploy).
:::

### Response format (version 1)

[`serialize-routes.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/serialize-routes.ts) builds each node from the fields below; no other property of a route (its handler, validators, `allowedContentTypes`, `maxBodySize`) reaches the answer.

```ts
interface RoutesDoc {
    version: 1
    pathPrefix: string // the core's API_PATH_PREFIX
    httpRoutes: RouteDocNode[]
    wsRoutes: RouteDocNode[]
}
type RouteDocNode = RouteDocGroup | RouteDocRoute // a group has the `group` field
interface RouteDocGroup {
    prefix: string
    description?: string
    middlewares: string[]
    rateLimit?: { windowMs: number; maxRequests: number }
    group: RouteDocNode[] // routes and nested groups in declaration order
}
interface RouteDocRoute {
    url: string // as declared; without contractPath, relative to the groups
    method: string // get, post, put, patch, del…; `ws` for a WS route
    description?: string
    contractPath?: string // a contract route: its whole path under the API prefix, group prefix included
    middlewares: string[]
    rateLimit?: { windowMs: number; maxRequests: number }
    groupRateLimit?: { windowMs: number; maxRequests: number }
    inputSchema?: Schema // body: validator.describe()
    querySchema?: Schema // query string: queryValidator.describe()
    outputSchema?: Schema // ResponseSchema
    bodyLimits?: { kind: string; maxBytes: number }[] // json, multipart…; routes with a body only
    // HTTP routes only:
    pathParams?: string[] // the `:name` segments of the full path, group prefixes included
    files?: { name: string; required: boolean }[] // a multipart contract: its file fields
    successStatus?: number // 201, 202 or 302 when declared; absent means 200
    responses?: { status: number; description: string }[] // ascending; see below
    security?: ('sessionCookie' | 'csrfToken')[] // every scheme the request needs; absent: none
}
interface Schema {
    expression: string
    fields: { name: string; type: string; required: boolean }[] // top-level fields
    jsonSchema?: unknown // JSON Schema 2020-12; a morph is shown by its input, an `undefined` branch as `{ not: {} }`
}
```

**Statuses and security** of an HTTP route are derived, never declared:

- The success is `200`, or the `successStatus` the route declares (`201`, `202`, or `302` for a redirect) in its place. The core adds what it checks before the handler: `400` for a route with path parameters (an invalid value) and for a route that reads a body (malformed), `413` and `415` for a body, `422` for a body or query schema, `401` for `signedInBeforeBody`, and `429` for every route (the global per-IP budget).
- A middleware adds what it describes about itself through `describeMiddleware` ([`middleware-doc.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/middleware-doc.ts)): `auth_guard` gives `401` and `sessionCookie`, `csrf_guard` gives `403` and `sessionCookie` + `csrfToken` on unsafe methods only, `can:<permission>` gives `403`, `session_web` gives `403` for a recovery session (not on a route with `allowInRecovery`) and `503` when the session store does not answer. Every middleware of the kernel has a description (`kernel-middleware-docs.spec.ts` fails otherwise; one that answers nothing carries an empty one). Every middleware the route runs counts, the ones of its groups included, so a route inside an `authenticatedGroup` lists them even when its own `middlewares` is empty.
- An error the handler answers itself (`404`, `409`…) is not listed: the OpenAPI document covers it with `default`.

`/doc/routes` and the [OpenAPI document](/en/backend/openapi) read the same fields.

**The full path of a route** is built by the client as follows:

- with `contractPath` → `/<pathPrefix>/<contractPath>`. Group prefixes are **not added**: the contract names the whole path, and the `url` of such a route already contains the group prefix too;
- without `contractPath` → `/<pathPrefix>/<group prefix>/…/<nested group prefix>/<url>`.

An example: the group `orders` with a contract route, and the nested group `files` with a route without a contract:

```json
{
    "prefix": "orders",
    "middlewares": [],
    "group": [
        {
            "url": "/orders/cancel",
            "contractPath": "/orders/cancel",
            "method": "del",
            "middlewares": []
        },
        {
            "prefix": "files",
            "middlewares": [],
            "group": [{ "url": "upload", "method": "put", "middlewares": [] }]
        }
    ]
}
```

The full paths: `/api/orders/cancel` (not `/api/orders/orders/cancel`) and `/api/orders/files/upload`.

The reference answer is [`__fixtures__/routes-doc.v1.json`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/__fixtures__/routes-doc.v1.json): the serializer's output for a set of typical routes (body, query, middleware, a nested group, a contract, WS), and [`routes-doc-contract.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/routes-doc-contract.spec.ts) checks the answer matches it. The external client keeps a copy of the same file.

**Version.** `version` goes up only with an incompatible change: a field removed, renamed or retyped. A new optional field does not change it. A format change is a change of the fixture (`UPDATE_ROUTES_DOC_FIXTURE=1 pnpm --filter backend exec vitest run routes-doc-contract`) and of its copy in the client.

### Workflow

1. From the root run `make dev-doc-routes` (`pnpm dev:doc-routes`): the backend alone with `DOC_PAGE=true`. `APP_ENV` comes from `packages/backend/.env` (`local` in the template).
2. Start the [API Playground](/en/playground/) from its repository ([Blazheiko/api-playground](https://github.com/Blazheiko/api-playground)): it proxies `/<prefix>` to the backend through its Vite dev server, loads `/<prefix>/doc/routes` and lets you call HTTP and WS routes by hand. For `POST` requests from the playground add its origin `http://localhost:5174` to `CSRF_ALLOWED_ORIGINS` (the command is on the [API Playground](/en/playground/#running-the-core-for-the-playground) page).

::: tip Updating an existing checkout
`make env` never changes the existing values of `packages/backend/.env` (it only adds missing queue keys), and the old template had `DOC_PAGE=true`. Set `DOC_PAGE=false` there (or remove the line), or a plain `make dev` serves the route map too; the start log warns about it.
:::

**OpenAPI.** `make openapi` (`pnpm --filter backend openapi`) writes an OpenAPI 3.1 document built from the same routes doc: see [OpenAPI](/en/backend/openapi). It does not replace `/doc/routes`: OpenAPI does not describe WS routes.
