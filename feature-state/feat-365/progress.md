# feat-365 progress

Ф2 pilot (steps 1–2) of `docs/plan/template-simplification-plan.md` on the `notifications` routes.
Branch `refactor/feat-365-route-schemas-pilot` (solo mode).

## Current state

Implemented; status `review`: the owner accepts the pilot before step 3 (rollout) starts.

- `app/routing/contract-route.ts`: `defineRoute({ contract, schemas, handler })`,
  `defineAuthenticatedRoute`, `authenticatedGroup`. Schemas are checked against the contract with
  the registry's `EntryCheck`; the handler answers an `AppResult` and the route adds
  `status: 'success'`; an authenticated route gets `userId` and is refused (401, handler not called)
  without a user, whatever the middleware chain; it compiles only inside `authenticatedGroup`,
  which appends `auth_guard` after the group's explicit `session_web` / `csrf_guard`.
- `contract-registry.ts`: runtime route building factored into `toContractRoute`, types exported.
- `notifications`: `app/routes/notification-routes.ts` (schemas next to the routes), registry file
  `contract-schemas/notifications.ts` removed, controller = arrow handlers `(context, userId)`
  returning `AppResult<SuccessValue<Response>>`, no `requireUserId`, no `.bind`.
- `route-contracts.spec.ts`: every contract has exactly one route; a route has a response schema
  (and a body schema for POST/PUT/PATCH); a registry entry and local schemas for one route are
  named; no registry entry without a route; no duplicate method+path.
- `layering.spec.ts`: controllers, routes, routing, middlewares, websocket import no
  `database/schema|relations|db` (negative control with a synthetic leak edge); transformers import
  no service and no repository at run time.
- Docs: ADR 0005 addendum 2026-12-07 (declarations per route 3 → 2, files per new group 3 → 2),
  `documentation/{,en/}backend/routing.md` pilot section, `backend-feature` skill note, plan Ф2
  revised (first commit) and marked.

## Review fixes (review of 11dd5459)

- Layout: a route group is a file in `app/routes/http/` (`notifications.ts`); `http-routes.ts` only
  includes it. The other groups move there one per PR in the new form (step 3), not mechanically
  first.
- P1: `authenticatedGroup` takes only `session_web` / `csrf_guard` before `auth_guard` (type and
  start-time check); group permissions go to `permissions` and run after `auth_guard`; order test
  through `routesHandler`.
- P2: `fromResult` sets `status: 'success'` after the value's fields; regression test (mutation of
  the order turns it red).
- P3: the schema source is a property of the route (`hasLocalSchemas`), not a comparison of schema
  objects; negative test with the same schema objects as the registry entry.
- 4: `defineRoute` / `defineAuthenticatedRoute` accept any contract (the handler answers what the
  response schema accepts: `/ready`, redirects); `fromResult` is the AppResult adapter for
  `status: 'success'` routes.

## Second review fixes (review of 224948f1)

- P2: the type of `fromResult` replaces the value's `status`
  (`DistributiveOmit<T, 'status'> & { status: 'success' }`) instead of intersecting it, which
  collapsed to `never` for a literal `status: 'ok'` and let any body through. Negative type tests: a
  numeric id behind `status: 'ok'`; `fromResult` on a schema without a success branch. With the old
  type both `@ts-expect-error` are unused (typecheck red); restored → clean.
- `make check`: exit 0 (backend 4194, frontend 2017, landing 103, playground 129).

## Evidence of Completion

- Baseline: `./init.sh` in a clean worktree of `origin/dev` 840bc0e1: exit 0 (backend 4171,
  frontend 2017, landing 103, playground 129).
- `make check` (after review fixes): exit 0. backend 4194 passed (+23), frontend 2017, landing 103, api-playground 129;
  bundle graph 850 modules, no schema; cold start /login 136.3 KB of 136.7 KB.
- `PG_TEST_URL=… REDIS_TEST_URL=… make test-pg`: 72 files, 731 passed, 0 skipped
  (after review fixes too; `notification-http.pg.test.ts`: 8/8 on a real uWS server with session_web, csrf_guard,
  auth_guard, PostgreSQL and Redis — the golden path of the six pilot routes).
- `pnpm docs:build && pnpm docs:verify`: all checks passed.
- New tests: `contract-route.spec.ts` (9 runtime + compile-time `@ts-expect-error` checks: body /
  query / response schema mismatch, missing query schema, wrong success value, handler wanting a
  field the schema lacks, contract without `status: 'success'`, authenticated route in a plain
  group, `auth_guard` given to `authenticatedGroup`); `notification-routes.http.spec.ts` (4: status
  added, 401 without user with middlewares stubbed open, strict → 500 / log → field stripped for an
  undeclared `passwordHash`); transformer: a new column is left out.
- Mutation: the 401 branch of `defineAuthenticatedRoute` replaced by a call of the handler →
  3 tests red; restored.
- Bundle boundary, negative: a value import of `ListNotificationsResponseSchema` in
  `packages/frontend/src/main.ts` → `check-bundle-graph` red (shared/responses 20 modules, ArkType
  113, shared/schemas 1); reverted → green.
- Not run: `pnpm --filter frontend test:e2e` (no frontend change); `make test-redis` (no Redis code
  changed; the Redis-backed notification HTTP test ran in the PG suite).
