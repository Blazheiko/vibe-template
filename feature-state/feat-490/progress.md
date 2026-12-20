# feat-490: Mutant rerun after the code-quality stages

## State

Started on `chore/feat-490-mutant-rerun` from `origin/dev` `05e79894` (all of feat-479…486 merged).

## Plan

Full `make mutants` with `PG_TEST_URL` and `REDIS_TEST_URL` (db 15) on the committed HEAD; delta against the feat-479 baseline (14 mutants: KILLED 13, SURVIVED 1) in `docs/quality/mutants.md`.

## Evidence of Completion

- `pnpm mutants` (full catalogue, `PG_TEST_URL` and `REDIS_TEST_URL` db 15) at `5708a3f7`: `mutants-summary: KILLED 17, SURVIVED 0, INVALID 0, TIMEOUT 0, NOT_VERIFIED 0`; every control pass green.
- Delta against feat-479 (14: KILLED 13, SURVIVED 1) recorded in `docs/quality/mutants.md`.
- `make format-check` clean; `node --test scripts/mutants.test.mjs scripts/invariants.test.mjs`: 37 pass.
- `make check` not rerun: only `docs/quality/mutants.md`, the registry and this file change; code is `origin/dev` `05e79894`, whose tree passed `make check` on the merge of feat-485 (frontend 2177, backend 4718, scripts 356).
