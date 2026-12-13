# feat-446 progress

Catalog of wire error reasons (`reason`). Contract: `docs/plan/template-simplification-f5-tasks.md`,
section "feat-446".

## State

Implemented; PR open for review. The "Mark done" commit (row to the archive, this folder removed)
comes after the review.

Baseline (`./init.sh` on `origin/dev` @ `ae82055c`): green — backend 306 files / 4389 tests,
frontend 148 / 2052, shared 171, landing 103, documentation 41.

## Reason inventory (backend, non-test code, scanned with the TypeScript checker)

- **Result variants instead of an internal reason:** `no_email` (password reset) and
  `already_verified` (verification mail). `issueTokenLocked` takes `skip(user)` returning a
  caller-defined `{ kind }`, returned as a value; no `badRequest` with an internal reason is left.
- **Catalog (62, `packages/shared/src/errors/reasons.ts`, 13 groups):** csrf (4, from
  `CsrfRejectReason`), session (4: `session_revoked`, `session_expired`, `current_session`,
  `logout_retry`), rateLimit (4), token (4), credentials (9), mfa (18, `MFA_REASONS` now a view of
  this group; `recovery_expired` dropped in review: nothing sent or read it), oauth (4), account (1), admin (3), query (3, incl. `invalid_cursor`),
  notifications (2), push (3), support (3).
- **Log / data only, out of the catalog:** seed statuses (`admin_not_created`, `already_exists`,
  `demo_disabled`, `exists_without_admin_role`, `missing_credentials`, `no_mfa_key`,
  `not_configured`, `production_like`), the token transaction outcome (`used` / `expired`), the
  push delivery `reason` field of a success response (`gone` / `rejected` / `network_error`),
  `reason` fields of log records (readiness, email-service, ws revocation, notification checks,
  mail triggers), the admin's free-text MFA reset reason (audit data), and the `access_changed`
  broadcast's `reason` (an event, not an error; its value is in the catalog anyway).

## Decisions

- Catalog keys are camelCase per group (`ErrorReason.csrf.tokenMismatch`); `CsrfRejectReason`
  keeps its name but its keys changed from PascalCase to camelCase (backend and frontend updated).
  `csrf-reasons.ts` / `session-reasons.ts` were removed; their exports live in `reasons.ts`.
- Local reason constants of features (`OAUTH_*`, `EMAIL_CHANGED`, `TOO_MANY_ATTEMPTS`,
  `VERIFY_PASSWORD_*`, `UNKNOWN_TIME_ZONE_REASON`, `NOTIFICATION_CHANNEL_*`) now point at the catalog.
- `HttpError` gained `reason(): ErrorReason | undefined` (default none) and `classifiedErrorBody`
  carries it: without it no real path reaches `sendErrorResponse` / `createWsErrorEnvelope` with a
  reason, so those two exits could not be tested on real responses.
- `createWsErrorEnvelope` takes `reason?: ErrorReason` (typed like the helpers) and an optional
  `route` for the log.
- The guard mode lives on a `globalThis` symbol: tests that reset modules get a fresh copy of the
  guard module, and the setup file must not import the guard (that would load the logger and
  config before a test sets its environment).
- `strict` (after review): `guardErrorReason` throws and records the violation on a `globalThis`
  slot; every exit calls `guardErrorReasonAtExit`, which catches it, logs the exception (route and
  code in its message) and answers HTTP 500 `internal_error` / a WS `internal_error` envelope, so no
  request hangs (the thrown-error path through `sendErrorResponse` used to leave the request
  unanswered). The setup file fails any test that leaves a violation behind; strict tests take
  theirs with `takeErrorReasonViolations()`.
- The rate limiter's fail-closed 503 used the code `rate_limit_unavailable`, which is not an
  `ErrorCode`: it is now `service_unavailable` (reason `rate_limit_check_failed`, the details object
  with the unknown kind dropped); nothing in the frontend read the old code. `security.md` updated.
- Log route spelling: every exit logs the route without a leading slash (`api/...`), the global
  rate-limit paths included.
- `issueTokenLocked`'s `skip` only accepts a literal `kind` other than `issued` (type test in the spec).
- Login form: a network failure shows `errors.generic`; a 422 shows `errors.code.validation_failed`.
  The form never showed server field errors (it validates on the client), so nothing regressed.
  `auth.errorServer` is still used by other forms and stays.
- Frontend: a central `errorText(t, answer)` (reason text → code text → generic) and texts for every
  reason and code in en/uk/pl. Only the login form uses it now (covers the login and CSRF golden
  path); the component-local reason maps (MFA, passkeys, …) stay as they are — moving them is the
  `useApiForm` work of Ф6. Login 429/500/503 now show translated code texts instead of the server's
  English message (the mock e2e expectations were updated).
- The new texts add ~6 KB gzip to `/login`: the cold-start budget was raised 144 000 → 151 000 B
  (owner rule: raise the budget instead of chasing bytes).
- Docs: new page `documentation/{,en/}backend/errors.md` (order 105); its table is checked by
  `packages/backend/src/app/shared/errors/error-reasons-doc.spec.ts`.

## Evidence of Completion

Review round (second run):

- `make check`: clean — backend 309 files / 4417 tests, frontend 149 / 2063, shared 175, landing 103,
  documentation 41, scripts 248; cold start uk 146 512 B of 151 000.
- `make test-pg`: 81 / 745 passed, 0 skipped; `make test-redis`: 25 / 257 passed, 0 skipped
  (throwaway containers on :5440 / :6390, stopped afterwards).
- Boundary spec: 9 passed (4 strict-mode cases: sendResponse, sendErrorResponse, WS dispatcher,
  createWsErrorEnvelope).
- `pnpm docs:build && pnpm docs:verify`: all checks passed.
- `pnpm --filter frontend test:e2e`: 278 passed.

First round:

- `make check`: clean — backend 309 files / 4408 tests (all suites in strict mode), frontend
  149 / 2060, shared 175, landing 103, documentation 41, scripts 248; cold start uk 146 512 B of
  151 000; no migration drift.
- `make test-pg` (`PG_TEST_URL` → throwaway `pgvector/pgvector:1.0.0-pg16-trixie` on :5440):
  81 files / 745 tests passed, 0 skipped (same as before the feature).
- `make test-redis` (`REDIS_TEST_URL` → throwaway `redis:7-alpine` on :6390): 25 files / 257 tests
  passed, 0 skipped.
- Boundary: `error-reason-exits.transport.spec.ts` (real uWS server, app kernel) 6 passed; with the
  guard disabled all 6 fail.
- `pnpm docs:build && pnpm docs:verify`: all checks passed.
- `pnpm --filter frontend test:e2e`: 278 passed, 0 failed, 0 skipped.
- Golden path: not driven in a real browser against a running backend. Covered by the mock e2e
  `e2e/mock/login.spec.ts` in en-GB and uk-UA (CSRF `fetch_site_cross_site` text, wrong password
  text, unknown reason → code text), plus the unit specs.
