# feat-479: Domain mutants baseline

## State

In progress on `chore/feat-479-domain-mutants`.

## Context

Plan `docs/quality/code-quality-gaps.md`, section "P0. Mutation testing": `scripts/mutants.mjs`
applies 10–15 domain mutants in a git worktree after a control pass on the original code,
verifies through the Vitest JSON report that each mutant's target tests executed, and records
KILLED / SURVIVED / INVALID / TIMEOUT / NOT_VERIFIED in `docs/quality/mutants.md`. Not in
`make check`. Survivors are findings for follow-up features, not fixed here.

## Baseline

`origin/dev` @ `c18fce20`.

## Evidence of Completion

(pending)
