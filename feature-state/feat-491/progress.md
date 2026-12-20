# feat-491 — Review fixes for the code-quality stages

## State

Branch from origin/dev at a306cc6e. Baseline `./init.sh` pending.

## Plan

1. Independent eslint-disable directive check in `scripts/eslint-guard.test.mjs` (bare directives, ratcheted rules need a reason), fixtures.
2. `shared` access: public `roleHasPermission`/`isStaffRole` without a catalog; parameterised logic in an internal module for the property tests.
3. `gen-screen` mock e2e: route match on a segment boundary.
4. Generated update/delete: revision wraps at int4 max instead of 22003.
5. `PGSQL_PASSWORD` whitespace-only value follows its declared semantics.
6. fast-check install check in a fresh worktree.

## Evidence of Completion

Pending verification.
