# feat-390: layer order applies to cross-feature imports

## State

Started. Branch `fix/feat-390-cross-feature-layering` from `origin/dev` (034c37a9).

## Plan

1. Baseline `make check`.
2. layering.spec.ts: an import of `features/<other>/index.ts` takes the roles of the files the index re-exports; the importer's layer must be allowed to reach each of them.
3. Fix the violations (support-budget.ts first).
4. Docs (uk + en) and the backend-feature skill.

## Evidence of Completion

Pending.

## Notes for Next Session

None.
