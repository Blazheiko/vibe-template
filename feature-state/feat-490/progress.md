# feat-490: Mutant rerun after the code-quality stages

## State

Started on `chore/feat-490-mutant-rerun` from `origin/dev` `05e79894` (all of feat-479…486 merged).

## Plan

Full `make mutants` with `PG_TEST_URL` and `REDIS_TEST_URL` (db 15) on the committed HEAD; delta against the feat-479 baseline (14 mutants: KILLED 13, SURVIVED 1) in `docs/quality/mutants.md`.
