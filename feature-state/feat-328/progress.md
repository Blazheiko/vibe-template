# feat-328 — progress

Spec: `docs/plan/typescript-hardening-2-spec.md` (feat-328). Branch
`chore/feat-328-backend-invariants` from `origin/dev` @ 72925731 (registry with feat-328
`in_progress`, #1022).

## State

Complete and verified; ready for `review`.

## What changed

- **`eslint.config.ts`**: a new self-contained block for `packages/backend/src/app/**/*.ts`
  (it ignores `**/*.spec.ts` and `**/*.test.ts`; `src/test-support/` is outside `app/`) sets
  `no-restricted-properties`:
    - `process.env` → "Read configuration in packages/backend/src/config (#config/*) and import
      it here". There are no sites today, so this is a guard.
    - `Date.now` → "Use nowUnixMs() from 'shared/brand'". It catches the call and a bare
      reference (`now: Date.now`).
    - `no-restricted-properties` is used for this, not `no-restricted-syntax`. The Redis-TTL
      block already sets `no-restricted-syntax` for `backend/src/**`, and a second block would
      replace its options.
- **`Date.now()` → `nowUnixMs()`**: 15 sites in 11 files. The spec's "11" counts files.
    - `scheduler/scheduler.ts`: the default clock is `{ now: nowUnixMs }`.
    - `scheduler/jobs/{auth-token-cleanup,audit-events-retention,notifications-retention,llm-prompt-retention}.ts`:
      `now: nowUnixMs`.
    - `services/ai/prompt-service.ts` (2 sites): `loadedAt` is now `UnixMs` (`unixMs(0)`).
    - `services/auth/auth-normalize.ts` (1), `services/auth/sms-challenge.ts` (2).
    - `services/auth/one-time-token.ts` (3): the expiry is
      `new Date(addMs(nowUnixMs(), options.ttlMs))`, and `ttlMs` is already `Milliseconds`.
    - `services/statistics/push-subscription-statistics-service.ts` (1).
    - `websocket/ws-coordinator.ts` (1): `nowUnixMs() - userData.timeStart`. `timeStart` is a
      plain `number` in vendor; feat-330 brands it.
- **Types**: no casts were added. `UnixMs` is assignable to `number`, so the `now: () => number`
  dependencies and the scheduler `clock` accept `nowUnixMs` unchanged. Arithmetic gives a plain
  `number`, as it did before.
- **Fake timers**: `nowUnixMs = () => Date.now() as UnixMs` reads `Date.now` at call time, so
  `vi.useFakeTimers()` and `vi.spyOn(Date, 'now')` still apply. The time-mocking specs of the
  touched modules pass (see below).

## Evidence of Completion

- **Rule proof** (temporary files, removed afterwards). `services/zz-violation.ts` contains
  `process.env.FOO`, `Date.now()`, a bare `Date.now` and `const { env } = process`. ESLint
  reports 4 errors, all `no-restricted-properties` with the messages above. An identical
  `zz-violation.spec.ts` reports no `no-restricted-properties` errors.
- `npx eslint packages/backend/src/app`: clean. `prettier --check` on the changed files: clean.
  `tsc --noEmit` (backend): clean.
- `pnpm --filter backend test` (full backend suite): `Test Files 3 failed | 272 passed (275)`,
  `Tests 3 failed | 4115 passed (4118)`. All 3 failures were timeouts on a machine with load
  average around 50:
    - 2 were 15 s test timeouts (`auth-service.contract.spec.ts` logoutAll and
      `oauth-service.spec.ts` resendFirstEmailLink).
    - 1 was the 20×50 MiB `upload-limits.transport.spec.ts` (`vendor/`, untouched).
      Rerunning those 3 files plus `src/app/scheduler`, `src/app/services/ai`,
      `services/auth/one-time-token*` and `services/auth/sms*` gave `Test Files 25 passed (25)`,
      `Tests 485 passed (485)`.
- **`make check`** (coordinator, 2026-12-02, merged with dev @ `0a076ee9`, i.e. with feat-329,
  324 and 326): exit 0. `verify-makefile: 55 targets OK`; lint 0 errors (3 pre-existing frontend
  warnings); `check-bundle-graph: 844 modules`; backend `Test Files 275 passed (275)`, `Tests
4120 passed (4120)`; frontend `131 / 1862`; landing `6 / 103`; api-playground `11 / 115`;
  shared `164 / 0 fail`; documentation `26`; scripts `69`.
- **`make test-pg`** (`PG_TEST_URL` = local pgvector:pg16, `REDIS_TEST_URL` db 15): `Test Files
72 passed (72)`, `Tests 731 passed (731)`, 0 skipped.
- **`make test-redis`** (`REDIS_TEST_URL` db 15): `Test Files 22 passed (22)`, `Tests 257 passed
(257)`, 0 skipped.
- Converted sites on DB/Redis paths (covered by the runs above): PG — `one-time-token.ts`,
  `sms-challenge.ts`, `push-subscription-statistics-service.ts`, `prompt-service.ts` (`load`),
  the 4 retention/cleanup jobs, `ws-coordinator.ts`; Redis — `scheduler.ts` clock; pure —
  `auth-normalize.ts`.
- **Golden path**: there is no behaviour change. `nowUnixMs()` is `Date.now()` with a type, and
  every site computes the same values.

## Notes for Next Session

- feat-330 brands `UserConnection.timeStart` as `UnixMs`. The `ws-coordinator.ts` subtraction
  can then become `diffMs`.
