# feat-364 progress

Second review of feat-363 (dev @ 2c5fc1d7). Branch `chore/feat-364-review-2-fixes` (solo mode).

## Findings and fixes

1. **P2 · a staged change undone in the working tree was missed.** Reproduced: a backend file
   changed, `git add`, then the file restored to the base → check-fast planned nothing (it diffed
   only merge base → working tree). Fix: `changedPaths` takes the union of
   `git diff merge-base HEAD`, `git diff --cached` and `git diff` (all `-z --no-renames`) plus the
   untracked files; a path missing from the working tree is a deletion. The repro now plans
   typecheck and tests of backend; a real-repository test covers it.
2. **P2 · dependency rule ambiguous for `cancelled`.** `docs/agents/workflow.md`,
   `issue-tracker.md`, the Workflow page (both locales), `schema.archive` of the registry and the
   archive note now say: only an entry with `status: "done"` satisfies a dependency; a `cancelled`
   one never does (it blocks until the plan names another); every archived id stays reserved.

## Evidence of Completion

- `make check`: exit 0. Tests passed: backend 4171, frontend 2017, api-playground 129, landing
  103, shared 168, documentation 34, scripts 159 (158 + 1 new).
- `pnpm docs:build && pnpm docs:verify`: exit 0, `verify-dist: all checks passed`.
