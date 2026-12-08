# feat-382 progress

Ф3 of `docs/plan/template-simplification-plan.md`: the admin LLM usage route group moved to
`app/features/llm-usage/` in the new route syntax. Branch `refactor/feat-382-features-ai-usage`
(solo mode).

## Current state

Implemented, checks green, PR #1185 open. Next: review, then the Close commit (archive move) and merge.

## Decisions

- Folder `features/llm-usage/`, not `features/ai/`: `services/ai/**` (providers, usage recording,
  budget) stays shared by support, prompts and the scheduler, and `prompts` is its own feature, so a
  `features/ai/` holding only the usage report would read as the Ф4 `ai` module while it is not.
- The read half of `llmUsageService` (`getTextUsage`, `getStats`) moved to
  `features/llm-usage/llm-usage-query-service.ts`: only the controller read it. The recording half
  (`recordText`, `textUsageRecorder`, `purgePromptText`) stays in `services/ai/usage/`.

## Evidence of Completion

- `./init.sh` baseline on the Start commit: green.
- Route table (`routesHandler(httpRoutes)`), origin/dev bec48770 vs branch: 99 routes, identical
  except the 2 usage handler names (`bound getTextUsage`/`bound getStats` -> `handler`).
- `make check`: green. backend 283 files / 4224 tests, frontend 2020, landing 103, api-playground
  129, shared 168, documentation 34, scripts 159; lint 0 errors, 3 warnings (as baseline).
- `make test-pg` (pgvector pg16 on 5440): 72 files, 731 passed, 0 skipped.
- `make test-redis` (redis 7 on 6390): 22 files, 257 passed, 0 skipped.
- `pnpm docs:build && pnpm docs:verify`: passed.
