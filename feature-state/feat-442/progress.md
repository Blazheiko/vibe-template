# feat-442: middleware maps passed to the handlers instead of a singleton

Status: in progress (implementation done; the coordinator runs `make check` and the PG/Redis
suites).

## Goal

Replace the process-wide middleware-maps singleton with explicit passing from `initServer` to the
HTTP and WS executors, like `wsRoutesByUrl` (principle 3 of
`docs/plan/backend-app-vendor-split.md`).

## Progress

- [x] Registry row and progress file
- [x] Core: maps passed through `configureHttp` / `configureWebsockets` to the executor
- [x] Specs updated
- [x] Documentation (uk + en)

## Decisions

- `MiddlewareMaps`, `HttpMiddlewareMap`, `WsMiddlewareMap` live in `vendor/types/types.d.ts`;
  `app/http/kernel.ts` keeps exporting `appMiddlewares: MiddlewareMaps`.
- Signatures:
    - `executeMiddlewares(names, context: HttpContext, httpMiddlewares: HttpMiddlewareMap)`
    - `executeWsMiddlewares(names, context: WsContext, wsMiddlewares: WsMiddlewareMap)`
    - `wsApiDispatcher(message, ws, userData, wsRoutesByUrl, wsMiddlewares: WsMiddlewareMap)`
    - `onMessage(ws, message, isBinary, wsRoutesByUrl, wsMiddlewares)` (and the internal
      `handleAdmittedMessage`)
    - `configureWebsockets(server, wsRoutesByUrl, wsMiddlewares)`,
      `registerHttpRoute(server, route, httpMiddlewares)`,
      `setHttpHandler(res, req, route, httpMiddlewares)`; `configureHttp(server, routes)` passes
      `routes.middlewares.http`, `listenWith` passes `routes.middlewares.ws`.
- `vendor/utils/middlewares/core/middleware-maps.ts` deleted; the "set maps after listen" step is
  gone. `initServer` keeps `idle | starting | started`: `starting` reserved synchronously before
  any registration, a second call refused while starting or started, back to `idle` when listen
  fails.
- An unknown name still throws `No middleware <name>` (`runMiddlewares` unchanged); the "no maps"
  state no longer exists: the map is a required argument, so a route that names a middleware can
  never run as if it named none.
- Retry after a failed listen: the failed start has already registered its handlers on the uWS
  app. Checked on uWebSockets.js (scratch script, HTTP `get` and `ws` registered twice on the
  same path): the last registration wins, so the retry's handlers, with its maps, replace the
  failed start's. Commented in `initServer`; `server-lifecycle.spec.ts` covers it (failed start
  with maps "failed", then a start with maps "started": the request runs only "started").

## Specs

- Direct executor / dispatcher callers pass the maps (`appMiddlewares.http` / `.ws`, or a local
  `httpMiddlewares` map in `session-store.redis.test.ts`); onMessage callers in
  `vendor/utils/network/ws-*.spec.ts` pass `WS_MIDDLEWARES`, and `ws-redis-unavailable.spec.ts`
  asserts the dispatcher receives it.
- `kernel-server.spec.ts`: the WS case goes through the `message` handler of the behaviour
  `initServer` registered with `fakeApp.ws` (real `wsMessageValidator` registered, as
  `app/start/index.ts` does; `wsSessionHandler` → `ok` and `touchSessionFromWs` mocked; reply read
  from `ws.send`).
- `server-start-once.spec.ts`: after the overlapping calls, the registered GET handler runs the
  first start's `mark` middleware only, and the WS behaviour hands `first.ws` (identity) to
  `onMessage`.
- `server-lifecycle.spec.ts`: a real uWS server with a `probe` route; failed start then a
  successful one runs the second start's middleware; a refused third start keeps serving with the
  first one's.

## Temporary-break check

`server.ts` edited to pass `{}` instead of `routes.middlewares.ws` (configureWebsockets) and
`routes.middlewares.http` (registerHttpRoute), then `npx vitest run
src/app/http/kernel-server.spec.ts`: both cases failed (HTTP: `expected '500 Internal Server
Error' to match /^401/`, log `No middleware test_session`; WS: log `No middleware
ws_can:users.read`). Reverted (copy restored, `routes.middlewares` occurrences back to 2), both
pass again.

## Narrow checks (2026-12-12)

- `cd packages/backend && npx tsc --noEmit -p tsconfig.json`: clean (PG/Redis tests typecheck).
- `npx eslint packages/backend/src`: clean.
- `npx vitest run src/vendor/start src/vendor/routing src/vendor/utils/network src/app/http
src/architecture src/vendor/utils/middlewares`: 82 files, 1112 tests passed.
- `npx vitest run src/app/features/notifications src/app/realtime src/vendor/utils/session
src/app/features/oauth`: 31 files, 605 tests passed (PG/Redis files excluded by the config).
- `node --test documentation/scripts/verify/code-links.test.mjs`: 7/7.
- `npx prettier --check` on every changed file: clean.

Not run here (coordinator): `make check`, `make test-pg`, `make test-redis`,
`pnpm docs:build && pnpm docs:verify`.

## Notes for Next Session

`layering.spec.ts`, `import-graph.ts`, `eslint.config.ts` not touched.

## Evidence of Completion (coordinator)

- `make check`: exit 0 (backend 4368, frontend 2052, landing 103, shared 171, documentation 41,
  scripts 248).
- `make test-redis`: 25 files, 257 passed, 0 skipped. `make test-pg`: 79 files, 739 passed, 0 skipped.
- `pnpm docs:build && pnpm docs:verify`: passed.
- Golden path by hand on this branch's backend: anonymous 401, user login 200,
  `GET notifications` 200, `GET admin/users` 403, WS open, WS `ws_can` 403, invalid WS messages
  `validation_failed`.
