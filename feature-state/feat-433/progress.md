# feat-433 progress

PR 4 of `docs/plan/backend-app-vendor-split-tasks.md` (step D): the scheduler engine into
`vendor/scheduler/`.

## State

Done; evidence below.

## Decisions

- `scheduler`, `schedule`, `job`, `job-lease`, `scheduler-state` (with their specs and Redis/PG tests)
  moved to `vendor/scheduler/`; `app-scheduler.ts` and `jobs/` stay; the `jobs` slot is unchanged.
- The engine imports the logger as `#vendor/utils/logger.js` (the ESLint rule inside vendor); the
  specs' `vi.mock('#logger')` resolves to the same file.
- `scheduler.redis.test.ts` had one test about readiness (`app/features/health`): it moved to
  `app/features/health/readiness-scheduler.redis.test.ts` with its own setup, so the engine's spec
  imports nothing of `app/` (no new boundary entry).
- `layering.spec.ts`: "the scheduler does not import repositories" covers `vendor/scheduler` (over
  all edges, since the layer helper looks at importers in `app/` only); "readiness does not depend
  on the scheduler" covers `vendor/scheduler` too. The resolver sample uses `app-scheduler.ts`.
- `scheduler.md` (both locales) says where the engine and the jobs live; the `scheduled-job` skill's
  description names both, and step 1 forbids `app/scheduler` and `vendor/scheduler` in the service
  (the `Checkpoint` / `PurgeCounts` types come from `vendor/utils/db`).

## Evidence of Completion

- `make check` with a probe job written by the updated skill (service with `Checkpoint` /
  `PurgeCounts`, `defineJob` from `vendor/scheduler`, registered in `jobs/index.ts` with its spec,
  removed after): every step green except `upload-limits.transport.spec.ts` (the known intermittent
  spec, failing when the frontend suite runs alongside). The backend suite alone at 8dff9182: 302
  files, 4363 passed.
- `make test-redis`: 25 files, 257 passed, 0 skipped. `make test-pg`: 79 files, 739 passed, 0 skipped.
- Profile `base` from 8dff9182: `make check` exit 0 (backend 3692 / 14 skipped, frontend 1518 / 3
  skipped). `full` holds every module, as the template does; the template run covers it.
- `job:run --dry-run` for `auth-token-cleanup` (feature), `llm-prompt-retention` (module `ai`),
  `audit-events-retention` and `notifications-retention`: each `ok`, matched 0.
- The backend with `SCHEDULER_ENABLED=true`: "Scheduler: started". Golden path by hand: anonymous
  401, user login 200, `GET notifications` 200, `GET admin/users` 403, WS open, WS `ws_can` 403,
  invalid WS messages `validation_failed`.
- `pnpm docs:build && pnpm docs:verify`: passed.
