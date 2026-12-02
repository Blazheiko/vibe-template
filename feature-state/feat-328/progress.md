# feat-328 — progress

Spec: `docs/plan/typescript-hardening-2-spec.md` (feat-328). Branch
`chore/feat-328-backend-invariants` from `origin/dev` @ 72925731 (registry with feat-328
`in_progress`, #1022).

## State

Implementation complete. The full `make check` is still owed: both attempts were cut short by
the machine (see Evidence). Once it is green, the branch is ready for `review`.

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
- **`make check`: NOT COMPLETED.** The baseline run (with the changes stashed) reached `eslint .`
  and was then killed by the host for low memory. Five sibling worktrees were running
  `make check` at the same time. To do: run `make check` on this branch and paste the tail here.
- **PG / Redis** (`make test-pg` / `make test-redis`): not run here (the local DB is shared).
  The coordinator runs them. Converted sites on DB/Redis paths:
    - PG: `one-time-token.ts`, `sms-challenge.ts`, `push-subscription-statistics-service.ts`,
      `prompt-service.ts` (`load`), the 4 retention/cleanup jobs (they compute the cut-off for a
      PG purge), and `ws-coordinator.ts` (the duration passed to `userOnlineService`).
    - Redis: `scheduler.ts` clock (the scheduler state and job lease).
    - Pure: `auth-normalize.ts`.
- **Golden path**: there is no behaviour change. `nowUnixMs()` is `Date.now()` with a type, and
  every site computes the same values.

## Notes for Next Session

- Run `make check` (then `make test-pg`, `make test-redis`) and record the output above before
  `review`.
- feat-330 brands `UserConnection.timeStart` as `UnixMs`. The `ws-coordinator.ts` subtraction
  can then become `diffMs`.
