# feat-505: Redis and PostgreSQL suites run one file at a time

## Current State

Implemented; baseline `./init.sh` was green. Next: PR to `dev`.

## Plan

- `scripts/test-summary.mjs` starts Vitest with `VITEST_MAX_WORKERS=1`, with a test.
- `.github/scripts/profiles.sh`: no `--retry=2`, comment corrected.
- `documentation/backend/testing.md` and its English twin.
- `make check`, `make test-redis` / `make test-pg` with `VITEST_MAX_WORKERS=2` set, docs, `Profiles` on the branch.

## Evidence of Completion

- `make check`: exit 0 (backend 4729, frontend 2177, shared 194, landing 103, documentation 88, scripts 367; 0 failed).
- `VITEST_MAX_WORKERS=2 make test-redis`, three runs: `test-summary: redis executed 259, skipped 0, failed 0` each.
- `VITEST_MAX_WORKERS=2 make test-pg`: `test-summary: pg executed 797, skipped 0, failed 0` (local PostgreSQL 17, without `PG_NO_VECTOR_TEST_URL`, so the no-pgvector server suite did not run locally; it ran in Profiles).
- `pnpm docs:build && pnpm docs:verify`: all checks passed.
- Profiles on the branch, no retries: https://github.com/Blazheiko/vibe-template/actions/runs/53257043472 green. redis 215 (base), 259 (full), 259 (template:add); pg 550, 798, 798; 0 skipped, 0 failed.
- Before the fix, locally: `VITEST_MAX_WORKERS=2` without retries failed 5 of 5 runs (1-5 tests each, ~17 s); with one worker the suite passes (~31 s).
