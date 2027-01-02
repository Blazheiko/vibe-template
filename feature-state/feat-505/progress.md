# feat-505: Redis and PostgreSQL suites run one file at a time

## Current State

Started 2027-01-02. Baseline: `./init.sh` before the change.

## Plan

- `scripts/test-summary.mjs` starts Vitest with `VITEST_MAX_WORKERS=1`, with a test.
- `.github/scripts/profiles.sh`: no `--retry=2`, comment corrected.
- `documentation/backend/testing.md` and its English twin.
- `make check`, `make test-redis` / `make test-pg` with `VITEST_MAX_WORKERS=2` set, docs, `Profiles` on the branch.

## Evidence of Completion

Pending.
