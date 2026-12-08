# feat-381 progress

Ф3 of `docs/plan/template-simplification-plan.md`: the admin route groups (except LLM usage) moved
to `app/features/admin/` in the new route syntax. Branch `refactor/feat-381-features-admin` (solo
mode).

## Current state

Implemented; PR to `dev` open for review. No Close/archive commit yet.

## What was done

- Moved to `features/admin/` (`git mv`): the four controllers of `controllers/http/admin/` (now
  `(context, userId)` arrow handlers; `controllers/http/admin/` removed), `admin-user-service`,
  `admin-online-users-service`, `admin-online-history-service`, `audit-events-query-service`,
  `audit-event-transformer` (from `app/transformers/`, read only by the audit query) and the tests
  `admin-user-service.spec`, `admin-pagination.pg`, `admin-user-role-http.pg`,
  `admin-audit-events-http.pg`.
- New `features/admin/routes.ts`: five `authenticatedGroup`s, one per permission (`users.read`,
  `users.roles.assign` 30/min, `users.mfa.reset` 10/min, `users.sensitive.read`,
  `audit.read.account` with `queryArrays: ['action']`), in the old order after the LLM usage group.
- New `features/admin/index.ts`: `adminOnlineUsersService` (the WS presence pushes its snapshot to
  the admin channel).
- `routes/contract-schemas/admin.ts` keeps only `textUsage` and `usageStats` (the LLM usage group
  stays in `http-routes.ts` with the registry).
- Kept: the admin WS channel (`services/admin/admin-ws-channel-service`, `admin-channel-subscribers`
  and their specs: WS, used by the coordinator, role and session sync); `role-assignment-service`,
  `user-role-service` (role CLI, guard, WS); `mfaResetService` through `features/mfa/index.ts`;
  the audit writer `services/audit/`; `userTransformer`; the repositories (shared barrel).

## Evidence of Completion

- Baseline `./init.sh` on the Start commit (clean worktree): green.
- Route table (`routesHandler(httpRoutes)`, origin/dev 22901954 vs branch): 99 routes, identical
  order, method, url, middlewares, group and route limits, validators, query arrays, response
  schemas, descriptions and route keys; only the 7 admin handler names differ.
- `make check`: green. Backend 283 files / 4224 tests, frontend 2020, landing 103,
  api-playground 129, shared 168, documentation 34, scripts 159; lint 0 errors (3 warnings, as on
  the baseline); no migration drift.
- `make test-pg` (throwaway pgvector pg16 on 5440, Redis 7 on 6390): 72 files, 731 passed,
  0 skipped.
- `make test-redis`: 22 files, 257 passed, 0 skipped.
- `pnpm docs:build && pnpm docs:verify`: passed.
- Golden path: the PG HTTP suites run a real server over the moved routes:
  `admin-user-role-http.pg` (401 without a session and 403 without `users.roles.assign`, a role
  change with its audit event, the `user_admin` delegation policy and the own role, 409/404/400/422
  bodies, an actor demoted since sign-in, the admin MFA reset ending the target's sessions),
  `admin-audit-events-http.pg` (both read scopes, filters, cursor) and `admin-pagination.pg` (users
  and online history pages). No frontend change; e2e not run.
