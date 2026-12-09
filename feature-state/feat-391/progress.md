# feat-391: no work outlives its test (password-reset-service.spec.ts)

## State

Implemented on `fix/feat-391-teardown-flake`; PR to `dev` open, awaiting merge.

## Cause

`password-reset-service.spec.ts` did not mock the notification center. A successful reset calls
`userNotificationService.security(..., 'password_reset')` (password-reset-service.ts:460 and
:601), which starts `notificationService.notify`: `deliver()` is not awaited, by design
(notification-service.ts:176), so the response never waits for it. In the spec that delivery ran
for real: Drizzle queries (`insert into notifications`, `select ... notification_preferences`)
against the PostgreSQL on localhost:5432, each printed by Drizzle's query logger through
`console.log`. They land in later tests, and when the I/O completes as the file finishes the
worker closes its RPC with the console call pending:
`EnvironmentTeardownError: Closing rpc while "onUserConsoleLog" was pending`. A minimal spec that
leaves logging I/O running reproduces that error 3/3. `auth-service.regression.spec.ts`
("allows setting a first password ...", `password_changed`) had the same leak.

## Fix

- Both specs mock `#app/features/notifications/user-notification-service.js` (as the other auth
  specs do) and assert the notice is sent.
- Guard: `src/test-support/no-postgres-in-unit-tests.ts` (setupFiles of the unit config) refuses
  every `pg.Client.connect` and fails the test during which one was attempted. The pg and redis
  configs set `setupFiles: []`. The full unit suite with the guard found exactly these 2 files.
- documentation/backend/testing.md (both locales): the setup file and the notification mock.

## Evidence of Completion

- Loop, 50 runs of both specs with 10 `yes` processes on 10 cores (under the shared lock):
  before (origin/dev specs): 50/50 runs leaked Drizzle queries to the real DB (299 queries),
  0/50 showed the teardown error itself (rare symptom); after: 0/50 leaking, 0/50 teardown
  errors, 0 failures.
- `make check` twice in a row clean: backend 284 files / 4242 tests, frontend 142 / 2020,
  landing 6 / 103, api-playground 12 / 129, shared 171, documentation 34, scripts 186.
- `make test-pg` (throwaway pgvector:pg16 on 5447 + Redis on 6397): 73 files, 734 passed,
  0 skipped. `make test-redis`: 22 files, 257 passed, 0 skipped.
- `pnpm docs:build && pnpm docs:verify`: passed.
- Found, not fixed (out of scope): `notifications-retention.pg.test.ts` does DB work outside its
  `skipIf`, so `test:pg` without `PG_TEST_URL` fails on that file and reaches localhost:5432.
