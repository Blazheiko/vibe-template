# feat-371 progress

Ф3 of `docs/plan/template-simplification-plan.md`: `prompts` moved to `app/features/prompts/` in the new
route syntax. Branch `refactor/feat-371-features-prompts` (solo mode).

## Current state

Implemented, in review.

- `app/features/prompts/`: routes (authenticatedGroup, `permissions: ['prompts.manage']` after
  `auth_guard`, schemas next to the routes), controller (arrow handlers; `testPrompt` takes the
  user id from the group instead of `auth.getUserId()`), prompt and prompt-test services,
  repository, transformer, tests. `index.ts` exports `promptService` and its types (support,
  startup).
- Found by the layer-order rule of feat-370: the controller serialized rows with the transformer.
  The service now does it (`promptService.views()` / `view(type)`, `PROMPT_TYPES` and
  `isPromptType` moved with them); test added.
- Registry entry `contract-schemas/prompts.ts` removed; repository and transformer left their
  barrels.
- `prompt-test-service.spec.ts` left the `no-conditional-expect` exceptions (1 report fixed).
- Docs: ai, caching-etag, database, repositories, transformers (uk/en).

## Evidence of Completion

- Baseline: dev @ d937de02 = tree of #1173 that passed `make check`.
- `make check`: exit 0. backend 4210, frontend 2020, landing 103, api-playground 129; migration
  drift none.
- `make test-pg` (PG + Redis URLs): 72 files, 731 passed, 0 skipped (incl. prompt-audit and
  admin-audit-events HTTP). `make test-redis`: 257 passed.
- `pnpm docs:build && pnpm docs:verify`: all checks passed.
- Not run: frontend e2e (no frontend change).
- Left as is: `promptTransformer.serialize` spreads the row (`...rest`); the plan's rule is an
  explicit field list. A follow-up, not this move.
