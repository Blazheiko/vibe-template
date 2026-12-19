# feat-479: Domain mutants baseline

## State

Implemented on `chore/feat-479-domain-mutants`; PR to `dev` open for review (not merged, `make feature-finish` not run).

## Context

Plan `docs/quality/code-quality-gaps.md`, section "P0. Mutation testing": `scripts/mutants.mjs`
applies 10–15 domain mutants in a git worktree after a control pass on the original code,
verifies through the Vitest JSON report that each mutant's target tests executed, and records
KILLED / SURVIVED / INVALID / TIMEOUT / NOT_VERIFIED in `docs/quality/mutants.md`. Not in
`make check`. Survivors are findings for follow-up features, not fixed here.

## Baseline

`origin/dev` @ `c18fce20`.

## Files

- `scripts/mutants.mjs` (runner), `scripts/mutants/catalogue.mjs` (14 mutants), `scripts/mutants.test.mjs` (20 tests, run by `pnpm test:scripts`).
- `Makefile` target `mutants`, root script `mutants`; `documentation/{,en/}reference/make.md` and `scripts.md` rows (doc-drift).
- `docs/quality/mutants.md`: how to run, generated table, findings.

## Evidence of Completion

- `./init.sh` baseline at `c18fce20`: green (backend 4632, frontend 2172, landing 103 tests).
- `node --test scripts/mutants.test.mjs`: 20 pass, 0 fail.
- `make mutants` with `PG_TEST_URL` (local PostgreSQL + pgvector, throwaway `vibe_test_*` DBs) and `REDIS_TEST_URL` (db 15), code at `60ab575d`:
  `mutants-summary: KILLED 13, SURVIVED 1, INVALID 0, TIMEOUT 0, NOT_VERIFIED 0` (13 from the full run, `private-field-admin-user-phone` rerun with `--only` after adding the admin HTTP suite to its checks). Every row has a green control pass; ~8 min for the catalogue.
  Killing check: pg 8, unit 5, tsc/lint 0.
- SURVIVED `route-csrf-avatar` (avatar routes without `csrf_guard`): finding with mechanism in `docs/quality/mutants.md`, not fixed here. Fragile kills noted there: `owner-notification-mark-all`, `private-field-admin-user-phone` (unit spec blind).
- `make check`: green (shared 177, backend 331 files / 4632 tests, frontend 160 / 2172, landing 103, scripts 307, documentation 51). First run failed on doc-drift (`pnpm mutants` missing from `reference/scripts.md`), fixed, rerun green.
- `pnpm docs:build && pnpm docs:verify`: `verify-dist: all checks passed`.
- Golden path by hand: `make mutants ARGS=--list` prints the catalogue; `--only` updates one row and keeps the rest (seen on the rerun above).

## Review fixes (coordinator review of #1328)

- KILLED by a test check needs a named target that failed; a failure outside the targets is NOT_VERIFIED (`failed outside targets: …`) and the later checks still run (`isDecisiveFailure`).
- SIGINT/SIGTERM: the process groups of the running checks get SIGTERM, then SIGKILL after 3 s; the worktree is removed and pruned; exit 130/143; nothing is reported. By hand: SIGINT during the PG control pass of `mfa-second-step-totp-only` exited 130, 3 vitest processes before and 0 after, no `mutants-*` worktree left. An interrupted PG suite leaves its `vibe_test_*` database (Vitest teardown does not run).
- Base profile: the catalogue tests skip a mutant whose module is missing (`missingModule`, shared with the runner). In a project from `node scripts/new-project.mjs --profile base` (scratchpad, deleted afterwards): the new `scripts/mutants.test.mjs` passes 24/24, the previous version failed 2. The runner finds the root from its own path, so `--list` works without `.git`.
- Hardened tests: `notification-repository.pg.test.ts` markAllUpTo puts the foreign row below `upTo` (alone with the mutant: `expected 13 to be 12`); `admin-user-service.spec.ts` uses `toStrictEqual` and a new test for columns the list does not name.

### Evidence after the fixes

- `node --test scripts/mutants.test.mjs`: 24 pass.
- `make mutants` (PG + Redis URLs) at `87c6b398`: `KILLED 13, SURVIVED 1, INVALID 0, TIMEOUT 0, NOT_VERIFIED 0`; pg 7, unit 6. `tx-token-consumed-outside` rerun with `--only` after its unit test was added as a target (it had been KILLED by pg in the full run because the unit failure was outside its targets).
- `make check`: green (shared 177, backend 331 files / 4633 tests, frontend 2172, landing 103, scripts 311, documentation 51).
