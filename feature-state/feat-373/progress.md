# feat-373 progress

Ф3 of `docs/plan/template-simplification-plan.md`: `account` moved to `app/features/account/` in
the new route syntax. Branch `refactor/feat-373-features-account` (solo mode).

## Current state

Implemented; PR open for review (the "Close feat-373" archive commit comes after review).

## Baseline

`./init.sh` on the start commit: every step green except `test`, which failed at vitest startup
with `ENOTEMPTY: rmdir node_modules/.vitest-cache` (four packages starting vitest at once over the
same cache folder), not a test. `make test` re-run alone: backend 4210, frontend 2020, landing 103,
api-playground 129, all passed.

## What moved (app/features/account/)

- `account-controller.ts`, `account-sessions-controller.ts` (+ specs) from
  `controllers/http/user/`; handlers are `(context, userId)`, the `requireUserId` +
  `unauthorized()` blocks are gone. `listSessions` and `revokeSession` still answer 401 for a
  request without a session record, `revokeOtherSessions` `session_revoked`, as before.
- `account-service.ts`, `session-list-service.ts` and their tests (`account-http.pg`,
  `account-preferences.pg`, `account-service.pg`, `account-service.spec`,
  `account-sessions-http.pg`, `account-throttle.redis`, `session-list-service.spec`) from
  `services/user/`.
- `profile-transformer.ts` (+ spec) and `session-transformer.ts` from `transformers/`: only
  account-service and session-list-service use them; removed from the transformers barrel.
- `routes.ts`: one `authenticatedGroup` (prefix `account`, `session_web`, `csrf_guard`), the six
  routes in the old order with their schemas; `routes/contract-schemas/account.ts` and its registry
  entry are deleted.
- `index.ts`: `accountService` (main-service, the init answer) and `sessionDeletionLock`
  (app/start).

## Kept in place

- `services/user/user-role-service.ts`: permission guard, WS coordinator and role sync use it.
- `services/user/role-assignment-service.ts`: admin user controller and the role CLI.
- `repositories/user/user-preferences-repository.ts`: also read by `new-sign-in-notice.ts` (auth).

## Notes

- The auth PG suites that need `sessionListService` / `sessionDeletionLock` import
  `features/account/session-list-service.js` directly (tests are outside the layering rules, as
  feat-372's `shared-brands.spec.ts`). Through `index.ts`, `sign-in-audit.pg.test.ts` also loaded
  account-service, whose imports reach the session handler that needs `APP_KEY`, which that suite
  does not set.
- `eslint.config.ts`: the `no-conditional-expect` exception for `account-sessions-http.pg.test.ts`
  follows the file (still has reports), sorted.
- Docs (uk + en): account, auth ("Checking who makes the request" now shows the
  authenticatedGroup handler), routing (registry example switched to `mfaContracts.totpConfirm`;
  the "Plan" warning lists the five feature groups declared this way), transformers, websocket.

## Evidence of Completion

- `make check`: exit 0 (backend 282 files / 4210 tests, frontend 2020, landing 103,
  api-playground 129, shared 168, documentation 34; no migration drift; lint 0 errors, the 3
  warnings are the existing ones in frontend e2e).
- `make test-pg` (`PG_TEST_URL=postgres://postgres:postgres@127.0.0.1:5440/postgres`,
  `REDIS_TEST_URL=redis://127.0.0.1:6390`, throwaway `pgvector/pgvector:pg16` and
  `redis:7-alpine` containers): 72 files, 731 passed, 0 skipped.
- `make test-redis`: 22 files, 257 passed, 0 skipped.
- `pnpm docs:build && pnpm docs:verify`: passed.
- Golden path: the account routes run through the real route table in `account-http.pg.test.ts`
  and `account-sessions-http.pg.test.ts` (profile read/update and 401 without a user, session
  list, revoke one, revoke others with renewal), all green; `GET /account/access` through
  `route-access.spec.ts` and the controller spec.
- Not run: frontend e2e (no frontend change).
