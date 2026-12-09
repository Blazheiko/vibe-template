# feat-390: layer order applies to cross-feature imports

## State

Implemented, merged with origin/dev (353bcebc, feat-389), checks green on the merged state. PR open.

## Rule

An import of another feature's `index.ts` (from a file of a feature) takes the layer of what it
takes: each imported name is followed through the index's `export … from` lines (recursively
through an index that re-exports another index) to the file that declares it, and that file's
role must be in `FEATURE_LAYER_IMPORTS[importer role]`, the table that already orders the layers
inside a feature. Types count like values. A name not re-exported by name, and a whole-module
import (namespace, side effect, dynamic, `typeof import`), reach every file the index imports. A
file outside the features reached through an index counts as a repository (repositories,
database modules), a service (`app/services/`) or a helper.

## Violations found and fixed

- `app/features/support/support-budget.ts` (helper) -> `#app/features/prompts/index.js`
  `{ promptService }` (service). Fixed: `estimateSupportParts(message, configuredMaxTokens)` takes
  the configured output limits as an argument; `support-service.ts` passes
  `(type) => promptService.getMaxTokens(type)`. Same arithmetic, same fallback to
  `supportConfig.defaultGeneration[type].maxTokens`, read at the same moment (admission).

No other violation: every other cross-feature index import comes from a service or a controller.

## Files changed

- packages/backend/src/app/layering.spec.ts (import bindings, the rule, 3 tests)
- packages/backend/src/app/features/support/support-budget.ts, support-budget.spec.ts
- packages/backend/src/app/features/support/support-service.ts, support-service.spec.ts
- documentation/backend/architecture.md, documentation/en/backend/architecture.md
- .claude/skills/backend-feature/SKILL.md

## Evidence of Completion

Baseline on origin/dev 034c37a9: `make check` clean (backend 284 files / 4234 tests).

On the merged state (8de6ec1e + this commit), under the shared lock:

- `make check`: clean. backend 284 files / 4238 tests passed, frontend 142 / 2020,
  api-playground 12 / 129, landing 6 / 103, shared 171 / 171.
- An earlier make check run had one failure, `upload-limits.transport.spec.ts` (the known flake,
  under load average ~100). Run alone: 7/7 passed; the next make check was clean.
- `make test-pg` (PG_TEST_URL and REDIS_TEST_URL set, throwaway containers on 5446/6396):
  73 files / 734 tests passed, 0 skipped, all 6 support PG suites included.
- `make test-redis`: 22 files / 257 tests passed, 0 skipped, both support Redis suites included.
- `pnpm docs:build && pnpm docs:verify`: all checks passed.
- Negative check: with the origin/dev `support-budget.ts` restored, layering.spec.ts fails and
  names `app/features/support/support-budget.ts (helper) -> #app/features/prompts/index.js
{ promptService } (service)`.
- Generator probe in a scratch worktree of the merged state: `pnpm gen:resource probe-things`,
  then layering.spec.ts and the generated specs: 3 files / 33 tests passed; `--remove` left a
  clean tree.
- Golden path: the support budget estimate is the same (support-budget.spec.ts unchanged
  numbers; a new support-service.spec.ts case shows an admin-set maxTokens reaching the
  reservation).

## Notes for Next Session

None.
