# feat-430 progress

PR 2 of `docs/plan/backend-app-vendor-split-tasks.md` (step B): route assembly and the middleware
executor into the core.

## State

Done; evidence below.

## Decisions

- `contract-types.ts` moved into `vendor/routing/`: it only needs the middleware names as a generic
  parameter (`RouteSettings<TMiddleware>`). The two kernel-typed aliases `HttpRouteList` /
  `WsRouteList` moved to `app/middlewares/kernel.ts`, next to the names.
- Assembly: `vendor/routing/assemble-route.ts` (`assembleContractRoute`, `assembleContractWsRoute`,
  `applyStrictPolicy`, `hasLocalSchemas`, `markLocalSchemas`); `app/routing/contract-route.ts`
  keeps the policy and re-exports `hasLocalSchemas` (the specs read it from there).
- Middleware maps: `initServer` receives `middlewares: { http, ws }` with the routes and sets them in
  `vendor/utils/middlewares/core/middleware-maps.ts`; the executor reads them and throws without
  them. A separate module keeps the ~20 server specs that mock the executor unchanged.
  `kernel.ts` exports `appMiddlewares` (both maps) for `index.ts` and the specs.
- `vendor/utils/routing/` merged into `vendor/routing/`.
- New rule in `layering.spec.ts`: every backend specifier of every spec resolves. Eight vendor
  specs mocked `../routing/ws-api-dispatcher.js` relatively; after the move the path pointed nowhere
  and vitest mocked nothing without a word.
- Boundary lists: the kernel pair is gone (2 direct pairs + 2 chains left). The raw-route links of
  the specs are gone too. `logout-all.redis.test.ts` gets a permanent link to
  `app/middlewares/kernel.ts`: its routes run `csrf_guard`, so it sets the app kernel itself (before,
  the executor imported it). One type test of `define-raw-route.spec.ts`, about `mapControllerError`
  in a response, moved into `app/controllers/shared/controller-error.spec.ts`.

## Evidence of Completion

- `make check` at 11c3c388 with a generated resource in the tree (`make gen-resource ARGS=probeitems`,
  removed after with `--remove`, tree clean): every step green except
  `upload-limits.transport.spec.ts` (20 parallel 50 MiB uploads, known to fail intermittently in a
  full run), 7/7 passed alone; then the whole backend suite without the generated resource:
  302 files, 4361 passed. Backend 4369 passed, frontend 2052, landing 103, shared 171,
  documentation 41; lint 0 errors (3 existing playwright warnings).
- `make test-redis`: 23 files, 257 passed, 0 skipped. `make test-pg`: 79 files, 739 passed, 0 skipped
  (local pgvector:pg16, Redis db 15).
- `kernel-server.spec.ts` with `initServer` not setting the maps (temporary break): both scenarios
  fail with "No middleware maps"; restored.
- An added `defineRawRoute` import in a feature fails ESLint (`no-restricted-imports`).
- `route-permissions.spec.ts`, `ws-routes.spec.ts`, `route-access.spec.ts` green; their expectations
  are unchanged (only the maps setup was added).
- `pnpm docs:build && pnpm docs:verify`: passed.
- Golden path by hand on this tree's backend (port 3110, scheduler off): anonymous `GET notifications`
  401, demo user login 200, `GET notifications` 200, `GET admin/users` 403, WS open, WS
  `admin/subscribe_online_users` 403 forbidden (`ws_can:`), malformed envelope and invalid payload
  `validation_failed`.
