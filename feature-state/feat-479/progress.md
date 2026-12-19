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
