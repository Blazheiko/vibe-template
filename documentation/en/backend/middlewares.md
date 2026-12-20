---
sidebar:
    group: backend
    order: 130
---

# Middleware

Middleware are functions that run **before** a route handler and can stop it from running: check the session, the CSRF token, a permission of the role. Which middleware run for a request is determined by the `middlewares` field on the route and its groups — see [Routing](/en/backend/routing#a-route-is-the-single-source-of-truth).

## In short, by example: closing a route to anonymous users

Middleware are set as a list of names on a route group (or on a single route) and run in order before the handler.

```ts
import { authenticatedGroup } from '#app/http/contract-route.js'

export const noteRoutes = authenticatedGroup({
    group: [/* defineAuthenticatedRoute({ contract, schemas, handler }) */],
    prefix: 'notes',
    // the group adds auth_guard itself, after these two
    middlewares: ['session_web', 'csrf_guard'],
})
```

The chain of these routes is `session_web → csrf_guard → auth_guard` ([Groups and prefixes](/en/backend/routing#groups-and-prefixes)).

| Middleware set                                              | Who gets through                             | Others get                                                   |
| ----------------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------ |
| none                                                        | everyone (like `GET /api/ping`)              | —                                                            |
| `session_web`, `csrf_guard`, `auth_guard`                   | logged-in users only                         | `401 unauthorized`                                           |
| `session_web`, `csrf_guard`, `auth_guard`, `can:users.read` | only a role with the `users.read` permission | `401` without login, `403` for a role without the permission |

Responses of `GET /api/admin/users` (`can:users.read`):

```text
no cookie             → 401 {"status":"error","code":"unauthorized","message":"Session expired or not found",...}
role w/o users.read   → 403 {"status":"error","code":"forbidden","message":"Access denied",...}
```

`session_web` must come first: the rest read the session that it sets up. The full list of middleware and how to add your own is below.

::: tip Web route or public API
`session_web` and `csrf_guard` are needed by routes that our frontend calls in the browser. Put routes for external clients (another server, a mobile app) in a separate group without them. Why and how: [Web routes and public API](/en/backend/web-and-api-routes).
:::

## Kernel middleware

All middleware are registered by name in [`src/app/http/kernel.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/kernel.ts). There are two maps, one per transport: `httpMiddlewares` (type `Middleware`, context `HttpContext`) and `wsMiddlewares` (`Middleware<WsContext>`). This way each middleware gets the context it was written for. The keys of the maps are the types `HttpMiddlewareName` and `WsMiddlewareName`: they type the `middlewares` of routes (`defineRoute`, `defineWsRoute`) and groups (`satisfies HttpRouteList` / `WsRouteList` in the route tables), so an unknown name or a middleware of the other transport is a `tsc` error. At runtime such a name is a `No middleware <name>` error.

| Name                  | File                                                                                                                                                                   | What it does                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `session_web`         | [`vendor/utils/middlewares/ws/session-web.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/middlewares/ws/session-web.ts)   | cookie-based session (used in HTTP groups)                                                                                                                                                                                                                                                                                                                                                                       |
| `csrf_guard`          | [`app/http/csrf-guard.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/csrf-guard.ts)                                           | for `post/put/patch/delete` checks in turn the `Sec-Fetch-Site` header (refuses `cross-site` and an unknown value; no header moves on), Origin/Referer and the CSRF token from the `csrfConfig.headerName` header (compared with `timingSafeEqual`); with `enforce = false` it only logs violations                                                                                                              |
| `auth_guard`          | [`vendor/utils/middlewares/core/auth-guard.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/middlewares/core/auth-guard.ts) | `401` with `code: "unauthorized"` if `auth.check()` is false                                                                                                                                                                                                                                                                                                                                                     |
| `can:<permission>`    | [`app/http/permission-guard.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/permission-guard.ts)                               | reads the role from the DB on every request; `403` with `forbidden` and `Access denied` if the role lacks the permission. With `MFA_REQUIRED_FOR_STAFF=true` (the default) a role with the permission but no second factor gets `403` with `reason: "mfa_required"`, and a session that has not proved the factor recently gets `mfa_session_required` ([Staff](/en/backend/mfa#staff)). Goes after `auth_guard` |
| `ws_can:<permission>` | [`app/http/ws-permission-guard.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/ws-permission-guard.ts)                         | for WS routes: the role of the connection (`userData.role`); without the permission or while the connection's admin channel is paused ([role sync](/en/backend/websocket#role-sync)) — `status "403"` with `forbidden` without calling the handler. HTTP `auth_guard`/`can:` do not work on WS: the WS context has no `auth` and no HTTP `responseData`                                                          |

`kernel.ts` generates `can:<permission>` and `ws_can:<permission>` for every permission of the catalog [`shared/src/access`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/access/index.ts) (`can:kb.read`, `can:users.read`, …); which route needs which permission is in [Roles and capabilities](/en/reference/roles-capabilities).

Details of sessions and CSRF are on the [Authentication](/en/backend/auth) and [Security](/en/backend/security#csrf) pages.

## How the chain runs

[`execute-httpMiddlewares.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/middlewares/core/execute-httpMiddlewares.ts) implements a classic `next()` chain: `executeMiddlewares` for HTTP and `executeWsMiddlewares` for the WS dispatcher take middleware from their transport's map by name (an unknown name is a `No middleware <name>` error) and return `true` only if **every** middleware called `next()`. The application hands the `httpMiddlewares` / `wsMiddlewares` maps of `kernel.ts` to `initServer` together with the routes, and `initServer` passes each as an argument to the handlers of its transport: `configureHttp` → `executeMiddlewares(names, context, httpMiddlewares)`, `configureWebsockets` → `onMessage` → `wsApiDispatcher` → `executeWsMiddlewares(names, context, wsMiddlewares)`. The handler runs when the chain has passed and `responseData.status` stayed in the 2xx range.

```mermaid
flowchart LR
  A[Request] --> L1[L1 per-IP]
  L1 --> B[route rate limit]
  B --> C[query validator]
  C --> D[body reading]
  D --> E[middleware 1..N]
  E -->|all called next| F[handler]
  E -->|status/payload without next| G[response]
  F --> G
```

## Custom middleware

The template is like `permission-guard.ts`: a function of type `Middleware` that either sets `status`/`payload` and returns, or calls `await next()`.

```ts
import type { HttpContext, Middleware } from '#vendor/types/types.js'
import { forbidden } from '#app/shared/errors/errors.js'
import { appErrorToPayload } from '#app/shared/errors/app-error-payload.js'
import { applyAppErrorStatus } from '#app/shared/errors/apply-service-status.js'
import { describeMiddleware } from '#vendor/routing/middleware-doc.js'

const myGuard: Middleware = async (
    context: HttpContext,
    next: () => Promise<void>,
): Promise<void> => {
    if (context.auth.getUserId() === null) {
        const error = forbidden('Forbidden')
        applyAppErrorStatus(context.responseData, error) // 403
        context.responseData.payload = appErrorToPayload(error) // { status: 'error', code: 'forbidden', ... }
        return
    }
    await next()
}

// What it answers instead of the route: /doc/routes and OpenAPI list it on its routes.
export default describeMiddleware(myGuard, {
    responses: [{ status: 403, description: 'Forbidden' }],
})
```

Then three steps, all of them required:

1. **The description.** An HTTP middleware of `kernel.ts` is exported through [`describeMiddleware`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/middleware-doc.ts), as above: [`kernel-middleware-docs.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/kernel-middleware-docs.spec.ts) fails for every middleware of `httpMiddlewares` without one, because its answers would otherwise drop out of `/doc/routes` and the [OpenAPI document](/en/backend/openapi) in silence. A middleware that answers nothing of its own is described with an empty `{}`. The fields of `MiddlewareDoc`: `responses` (each `{ status, description, unlessRoute? }`), `security` (`sessionCookie` / `csrfToken`, when it checks the session cookie or the CSRF token) and `methods` (only these route methods, for example the unsafe ones for CSRF). `unlessRoute` names a boolean setting of the route that removes this answer: `session_web` describes its `403` with `unlessRoute: 'allowInRecovery'`, so a route with `allowInRecovery: true` does not list that status.
2. **The name in the type.** Add the name to the `HttpMiddlewareName` union in [`kernel.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/kernel.ts) (for example `'my_guard'`) and the middleware as a key of `httpMiddlewares` (`my_guard: myGuard`). The map is typed `Record<HttpMiddlewareName, Middleware>`, so a key without its name in the union is a `tsc` error, and so is a route naming a name outside it. A WS middleware goes in `WsMiddlewareName` and `wsMiddlewares`, with the type `Middleware<WsContext>`, like `ws-permission-guard.ts`.
3. **The route or group.** Put the name in the `middlewares` of a route or group. Order matters: `auth_guard`/`can:<permission>` must come after `session_web`.

A full feature example is in [Adding a feature](/en/backend/adding-a-feature).
