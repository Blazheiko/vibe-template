# feat-378 progress

Ф3 of `docs/plan/template-simplification-plan.md`: the `main` route group (`main/init`,
`main/update-ws-token`) moved to `app/features/main/` in the new route syntax. Branch
`refactor/feat-378-features-main` (solo mode).

## Current state

Implemented; PR open to `dev`.

- `app/features/main/`: `routes.ts` (one `authenticatedGroup`, prefix `main`, `session_web` +
  `csrf_guard`, schemas next to each route), `main-controller.ts` (`init`, `updateWsToken` as
  `(context, userId)`), `main-service.ts` (`init`, `updateWsToken`), `main-service.spec.ts` (new).
  No `index.ts`: nothing outside the feature imports it.
- Stays (renamed after review to `controllers/http/core/health-controller.ts` /
  `HealthController` and `services/core/health-service.ts` / `healthService`): `ping`,
  `ready` (routes outside every group) and the unrouted demo handlers; `generate-ws-token-service`
  and `get-ws-url-service` (also used by auth and WS code); `contract-schemas/main.ts` keeps only
  `ping` and `ready`.
- Docs (uk + en): architecture, websocket, controllers, routing, web-and-api-routes, index,
  storage, repositories; `packages/backend/README.md` nested-group example; `config/csp.ts` comment.

## Evidence of Completion

- `./init.sh` baseline on the Start commit: green (backend 4209, frontend 2020, landing 103,
  api-playground 129).
- Route table: `routesHandler(httpRoutes)` dumped before (origin/dev 299778c3) and after: 99 routes,
  identical (url, method, middlewares, recovery/bootstrap flags, response schema, response check,
  description, order); handlers excluded from the comparison.
- `make check`: first run failed only on the known flake `upload-limits.transport.spec.ts`
  (feat-377); the spec alone passed (7/7); second `make check` green: backend 283 files / 4215
  tests, frontend 2020, landing 103, api-playground 129, shared 168, documentation 34, scripts
  159; lint 0 errors (3 existing frontend e2e warnings); no migration drift.
- `make test-pg` (throwaway pgvector pg16 on 5440, Redis on 6390): 72 files, 731 passed, 0 skipped.
- `make test-redis`: 22 files, 257 passed, 0 skipped.
- `pnpm docs:build && pnpm docs:verify`: passed.
- Golden path: covered by the PG HTTP suites that sign in and call `GET /main/init` over a real
  server (`account-http`, `session-revocation-http`: 200 signed in, 401 after revocation, anonymous
  cookie from the session bootstrap); no frontend change, e2e not run.

## Review fixes

how-backend-works (both locales) points the `main/init` walk-through at `features/main/routes.ts`
and the route row at both places; the service spec covers the profile-error 401, the recovery
payload and the CSRF token; feature route imports sorted; response types from `shared/responses`;
the core leftovers renamed to `HealthController` / `healthService` (docs follow). Checks: narrow
vitest 159 passed; backend tsc and eslint clean; `pnpm format:check` clean; `make check` green on
the first run (backend 283 files / 4219 tests, frontend 2020, landing 103, api-playground 129,
shared 168, documentation 34, scripts 159; 0 lint errors; no drift); `pnpm docs:build && pnpm
docs:verify` passed.
