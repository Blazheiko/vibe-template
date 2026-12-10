# feat-403: nightly check of the base/full profiles

## State

In progress. Started from `origin/dev` dd38305f; dependency feat-402 is archived as done.

## Scope

The "feat-403" section of `docs/plan/template-simplification-f4-tasks.md`: a nightly + manual
workflow running `new-project PROFILE=base|full` end to end and the `template:add` scenario, each
on its own PostgreSQL image, without a module list of its own; the schema comparison `full` vs
`base + add ai support`, the pgvector matrix (three cases) for the module migration and for `add`
with `external`, the landing check; run by hand on the branch, failure scenarios included; the plan
marks the first slice of Ф4 finished.

## Evidence of Completion

Pending.
