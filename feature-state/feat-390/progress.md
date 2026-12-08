# feat-390: layer order applies to cross-feature imports

## State

Implemented; checks below.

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

Pending.

## Notes for Next Session

None.
