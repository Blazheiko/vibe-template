# feat-445 progress

Test data factories for PG suites (Ф5, first feature; plan: `docs/plan/template-simplification-f5-tasks.md`,
PR #1273).

## State

Done; PR open, evidence below.

## Changes

- `packages/backend/src/test-support/factories/`: `createFactories(import.meta.url)` → `makeUser`, `makeAdmin`,
  `nextEmail`, `nextPhone`; `FACTORY_PASSWORD` + its precomputed `metautil` scrypt hash; file key = hash of the
  path relative to `src/` (email: 12 hex; phone: 6 digits, `+1555<prefix><3-digit n>`; phone only on request).
- `factories-a.pg.test.ts` / `factories-b.pg.test.ts`: the pair with counters from 1 in one run's database
  (rows kept on purpose until the run drops the database).
- `test-support/factories-collisions.spec.ts`: no two `*.pg.test.ts` share an email or phone key (salt as the fix).
- `test-support/no-manual-user-inserts.spec.ts`: manual `insert(users)` only in the two listed exceptions; the
  list only shrinks.
- 58 PG test files moved to the factories (net −383 lines). Kept `password: null` / `email: null` where the
  original row had none and the test depends on it (OAuth, passkey-only, claim flows, role re-auth, CLI);
  password constants used to sign in became `FACTORY_PASSWORD` (no scrypt per user); `gmail.com` addresses kept
  where the domain matters to OAuth trust; `'old-hash'` kept where the column is compared.
- `scripts/gen-resource.mjs` (generated PG test), `.claude/skills/backend-feature/SKILL.md`,
  `documentation/backend/testing.md` + `en/`: the factories.

## Deviations from the plan

- Phone prefix 6 digits instead of 4: with ~80 files, 4 digits collide with ~30 % probability; the spec catches
  any collision either way.
- No `makeSession`: PG tests do not insert sessions (they live in Redis and are made through the real handlers).
- Factories only for `users` (see Inventory).

## Inventory (2026-12-12, `dev` @ `a7a7e7d5`)

- `insert(users)` / `insert(schema.users)`: 66 + 3 calls in 60 PG test files.
- Other tables with manual inserts in ≥ 3 files: `smsAuthChallenges` (6), `passwordResetTokens` (6),
  `notifications` (5), `pushSubscriptions` (4, module `push`). Not given factories in this feature: their
  inserts set the very columns under test (token hash and expiry, flow, metadata, code hash), two of the
  notification files test constraints, two insert in bulk, and `push` is a module (base test-support must not
  import it). Recorded as a possible follow-up.
- Exceptions kept as manual inserts: `database/users-role-schema.pg.test.ts` (the CHECK constraint under
  test), `vendor/utils/errors/scrub-error.pg.test.ts` (an intended unique violation; vendor specs must not
  reach `app/` through the factories).

## Evidence of Completion

- Baseline `./init.sh` (worktree of `origin/dev` @ `a7a7e7d5`): backend 4379, frontend 2052, landing 103 tests
  passed; one failure in `scripts/new-project.test.mjs` ("the template checkout is unchanged") caused by this
  session editing docs in the same worktree during the run — not a baseline defect.
- `make test-pg` before the migration: 81 files, 745 tests passed, 0 skipped, 205 s (79 files / 739 tests
  existing + the new factory pair, 2 files / 6 tests).
- `make test-pg` after the migration: 81 files, 745 tests passed, 0 skipped, 188 s.
- `factories-a` / `factories-b` green in the same run; `factories-collisions.spec.ts` and
  `no-manual-user-inserts.spec.ts` green.
- `make check` exit 0 (after formatting `factories-collisions.spec.ts`, which the first run flagged): backend
  305 files / 4381 tests, frontend 148 / 2052, landing 6 / 103, shared 171, documentation 41, root scripts 248
  (incl. `new-project`); bundle graph, cold start (`/login` 139.0 KB of 140.6 KB), migration drift clean;
  3 pre-existing lint warnings in frontend e2e specs.
- `pnpm docs:build && pnpm docs:verify`: passed.
- Golden path by hand (throwaway worktree of this branch, removed afterwards): `pnpm gen:resource probe-widgets`
  → the generated `probe-widget-repository.pg.test.ts` uses `createFactories`; against PostgreSQL 1 file / 2
  tests passed; backend `tsc --noEmit` clean after `pnpm --filter shared build`.
