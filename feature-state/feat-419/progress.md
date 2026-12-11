# feat-419 — Brand specs move next to the modules they check

Plan: docs/plan/backend-app-root-specs.md, "Крок B: brand-спеки до власників (feat-419)". Stacked on
feat-418 (`refactor/feat-418-architecture-specs`, PR #1239): must merge after it.

## State

- Implemented 2026-12-11 on `refactor/feat-419-brand-specs-owners` from origin/refactor/feat-418-architecture-specs
  f03f62e7; status `review`.
- B1: `src/app/shared-brands.spec.ts` → `src/app/domain/ids-call-sites.spec.ts` (`git mv`). Exact duplicates of
  `domain/ids.spec.ts` removed (three `expect` lines in `brands text only through the constructors`:
  `UserId.parse('42')` → 42n, `UserId.parse('007')` → null, `UserId.parse(undefined)` → null; ids.spec.ts covers
  them in its `describe.each` over `UserId.parse`). No `it` and no `@ts-expect-error` removed: the `UserId = 5n`
  case differs from ids.spec.ts's `UserId = 1n` only by the literal, kept.
- B2: `src/app/secret-brands.spec.ts` → `src/app/domain/secrets-call-sites.spec.ts` (`git mv`); the `feat-271
(ADR 0007, …)` comment now says what the file guarantees; `feat-272 (T30)` dropped from one
  `@ts-expect-error` reason.
- B3: `src/app/time-brands.spec.ts` split and deleted:
    - `Redis TTL helpers take the unit of their command` → `src/vendor/utils/redis/redis-ttl.spec.ts` (new);
    - `the session TTL reaches Redis as Seconds` → `src/vendor/utils/session/session-ttl-call-sites.spec.ts`;
    - `the admin channel deadline is UnixMs` → `src/app/services/admin/admin-channel-subscribers-call-sites.spec.ts`
      (owner still in `services/admin/`, not moved to `features/`);
    - `shared/mfa time checks` → appended to `src/app/services/auth/mfa/staff-policy-consumers.spec.ts`;
    - `UnixSeconds`, `units of time and their operations` → `src/architecture/shared-time-units.spec.ts`
      (owner decision: the recommended option).
    - Coverage is preserved: bodies moved unchanged, except the three duplicate `UserId.parse` expects removed from
      `ids-call-sites` (B1), whose cases `ids.spec.ts` covers through its `describe.each`; each file imports only what it uses; history comments (`feat-271`, `feat-272`) rewritten.
- Imports: own module relative (`./ids.js`, `./redis-ttl.js`, …), others through `#app` / `#vendor`;
  `test-support` relative, as the neighbouring specs.
- `packages/backend/src/app/` root holds only folders.
- References (`git grep 'time-brands\|shared-brands\|secret-brands'`): updated `documentation/shared/index.md` and
  `documentation/en/shared/index.md` (link to `domain/ids-call-sites.spec.ts`), the "base rows" comments in
  `app/features/oauth/oauth-id-inputs.spec.ts` and `app/features/push-subscriptions/push-id-inputs.spec.ts`.
  Left: `docs/plan/backend-app-root-specs.md` (plan), this file and the registry description. No skill, script or
  config named them.

## Baseline

- `pnpm --filter backend exec vitest run`: 4289 passed.
- The five touched spec files (`shared-brands`, `secret-brands`, `time-brands`, `domain/ids.spec`,
  `staff-policy-consumers.spec`): 92 tests.
- `src/app/shared-brands.spec.ts`: 6 `it`, 7 `@ts-expect-error`.
- `src/app/secret-brands.spec.ts`: 6 `it`, 13 `@ts-expect-error`.
- `src/app/time-brands.spec.ts`: 8 `it`, 34 `@ts-expect-error`.
- Targets before: `domain/ids.spec.ts` 2, `services/auth/mfa/staff-policy-consumers.spec.ts` 0 `@ts-expect-error`
  (3 `it` / `it.each`).

## Evidence of Completion

- Counts after (`it` / `@ts-expect-error`):
    - `domain/ids-call-sites.spec.ts` 6 / 7 (= shared-brands);
    - `domain/secrets-call-sites.spec.ts` 6 / 13 (= secret-brands);
    - time split: `redis-ttl.spec.ts` 2 / 6, `session-ttl-call-sites.spec.ts` 1 / 4,
      `admin-channel-subscribers-call-sites.spec.ts` 1 / 6, `staff-policy-consumers.spec.ts` +1 / +3 (now 4 / 3),
      `architecture/shared-time-units.spec.ts` 3 / 15 → 8 `it`, 34 `@ts-expect-error` (= time-brands).
- Vitest on the moved files plus `domain/ids.spec.ts`: 8 files, 92 tests (same as before).
- `pnpm --filter backend typecheck`: green.
- Negative control (first `@ts-expect-error` of each file turned into a plain comment, `pnpm --filter backend
typecheck`, then restored): red in every file —
  ids-call-sites TS2345 (bigint → RowId), secrets-call-sites TS2345 (SessionBindingHash → TokenHash), redis-ttl
  TS2345 (Milliseconds → Seconds), session-ttl-call-sites TS2345 (Seconds → Milliseconds),
  admin-channel-subscribers-call-sites TS2345 (StaffDeadline → UnixMs), staff-policy-consumers TS2345 (number →
  Seconds), shared-time-units TS2345 (UnixSeconds → Seconds). After restore: green.
- `make check` (under `caffeinate -i`) exit 0: backend 299 files / 4289 tests (same count as the baseline),
  frontend 2061, shared 171, api-playground 129, landing 103, scripts 240, documentation 34; no migration drift.
- `pnpm docs:build && pnpm docs:verify`: passed.
- Review fix (2026-12-11): the documentation of `src/architecture/` (both locales: `backend/architecture.md`,
  `backend/index.md`, `backend/testing.md`) now says the folder also holds the type-contract checks of `shared` as a
  consumer compiles them, linking `shared-time-units.spec.ts`. Checked: `pnpm docs:build && pnpm docs:verify` passed,
  `prettier --check` on the touched files clean; `make check` not rerun (documentation and registry text only).
