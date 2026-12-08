# feat-376 progress

Ф3 of `docs/plan/template-simplification-plan.md`: `oauth` moved to `app/features/oauth/` in
the new route syntax. Branch `refactor/feat-376-features-oauth` (solo mode).

## Current state

Implemented, `origin/dev` (4eed5977, with #1177 and #1178) merged in; PR open to `dev`. No
Close/archive commit yet.

## What changed

- Moved to `packages/backend/src/app/features/oauth/`: `oauth-controller.ts` (+ spec),
  `oauth-service.ts` (+ spec), `oauth-pre-hijack.pg.test.ts`, `mfa-oauth.pg.test.ts` (from
  `services/auth/mfa/`: every case is an OAuth sign-in; it now imports the MFA modules through
  `#app/services/auth/mfa/*`).
- New `features/oauth/routes.ts`: a public group (providers, redirect, callback with
  `queryAllowExtra: true`, confirmLink) and an `authenticatedGroup` (resendEmailLink), both with
  prefix `auth/oauth`, `session_web` + `csrf_guard` and the same 20/min rate limit. The HTTP
  rate-limit key is `route:<ip>:<method>:<url>` (`vendor/utils/rate-limit/http-rate-limit.ts`),
  never per group, so two groups with the same limit give each route the budget it had.
- `routes/contract-schemas/oauth.ts` and its registry entry removed.
- Controller handlers are arrow functions; `resendEmailLink(context, userId)` without the
  `requireUserId` + `unauthorized()` block. The spec's "401 without a user" case is dropped: the
  `authenticatedGroup` wrapper and `auth_guard` cover it.
- Kept in place (used by auth/mfa too): `oauth-account-repository` and
  `oauth-link-verification-repository` (account claim, sign-in methods, password-reset notice,
  MFA sign-in, token cleanup), `account-claim-service` (password reset), `oauth-provider-titles`
  (new-sign-in, sign-in-method and password-reset notices), `oauth-account-repository.pg.test.ts`
  (with its repository), `config/oauth.ts` (Ф4); the auth suites that only partly use OAuth
  (`sign-in-audit`, `session-revocation-http`, `mfa-sign-in-http`, `session-store.redis.test`)
  import the feature files directly.
- No `index.ts`: no non-test module outside the feature imports OAuth code (like `avatar`).
- `sign-in-gate.spec.ts` lists the moved `auth.login(` call sites; the two `eslint.config.ts`
  exception entries follow their files, sorted.
- Docs (uk + en): oauth (paths; routes.ts, the two groups, the rate limit), auth, mail,
  controllers (paths; the path-parameter example reads `context.httpData.params.provider`; the
  `auth/` row of the controller-group table no longer cites OAuth), routing "Plan" warning lists
  `oauth`; first-endpoint and adding-a-feature snippets show `mainContracts` instead of
  `oauthContracts` as the last registry import.

## Evidence of Completion

- `./init.sh` baseline (clean worktree of the "Start" commit): green.
- Route table: a dump of `routesHandler(httpRoutes)` (method, url, middlewares, rateLimit,
  groupRateLimit, queryAllowExtra, queryArrays, validators, response schema, body limits,
  recovery flags, description, order; 99 routes) is identical to `origin/dev` 4eed5977.
- `make check` on the merged state: exit 0 (backend 282 files / 4209 tests, frontend 2020,
  landing 103, api-playground 129, shared 168, documentation 34; no migration drift; lint 0
  errors, the 3 existing frontend e2e warnings). Two earlier runs each had one unrelated flake
  (a vitest `EnvironmentTeardownError` in `password-reset-service.spec.ts`; a 400 instead of
  413/429 in `upload-limits.transport.spec.ts` under load); both specs pass alone (the latter 3/3).
- `make test-pg` (`PG_TEST_URL` on a throwaway `pgvector/pgvector:pg16`, `REDIS_TEST_URL` on
  `redis:7-alpine`): 72 files, 731 passed, 0 skipped.
- `make test-redis`: 22 files, 257 passed, 0 skipped.
- `pnpm docs:build && pnpm docs:verify`: passed.
- Golden path: the OAuth flow runs through the real controller and session layer in
  `session-store.redis.test.ts` (redirect, callback, state race) and the PG suites
  (`oauth-pre-hijack`, `mfa-oauth`, `sign-in-audit`), all green.
- Not run: frontend e2e (no frontend change).
