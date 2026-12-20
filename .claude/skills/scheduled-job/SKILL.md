---
name: scheduled-job
description: >
    Adds a periodic job to the backend scheduler (engine in vendor/scheduler, jobs in
    app/scheduler/jobs or a feature's jobs.ts): a clean-up, retention or other periodic work run by
    defineJob on a schedule. Use it when the user wants something to run on a schedule, every N
    minutes, hourly or daily (also "in the background every hour"), a periodic purge or retention,
    a cron-like task, or a new entry in app/scheduler/jobs. Work run once after an event is the
    background-job skill.
---

# Scheduled job

The source of truth is "Adding a job" in `documentation/en/backend/scheduler.md` (UA twin:
`documentation/backend/scheduler.md`), with the guarantees and their limits on the same page.
**Read that page first.** If it and this checklist disagree, the page and the code win: tell the
user the skill is stale. The living model is `auth-token-cleanup`, a job of the `auth`
feature: its service is `app/features/auth/auth-token-cleanup-service.ts` and its job
`app/features/auth/jobs.ts`, the feature form of steps 1 and 4; every other file named below has
its counterpart there.

## Step 0: Process (AGENTS.md)

The job is a `feat-XXX` feature of its own: a branch from `origin/dev` whose first commit sets its
row in `feature_list.json` and adds `feature-state/<feat-id>/progress.md`
(`docs/agents/workflow.md`). A new env variable or migration is public backend
behaviour: the pages in `documentation/backend/` and `documentation/en/backend/` change in the
same PR.

## Steps

Each step is done when its check holds.

1. **Service method.** In the owner of the data: a feature (`app/features/<name>/<job>-service.ts`),
   a domain several features share (`app/shared/<domain>/<job>-service.ts`) or an optional module
   (`app/modules/<name>/`), never a folder of its own. It takes the cut-off or plan,
   `dryRun` and `checkpoint` (`Checkpoint` of `vendor/utils/db/checkpoint.ts`), and returns
   `PurgeCounts` (`vendor/utils/db/purge-counts.ts`); it calls `checkpoint()` immediately before
   every query and loops until a batch comes back short. Done: the service imports neither
   `app/scheduler` nor the engine `vendor/scheduler` (only the two types above), and no query runs
   without a `checkpoint()` right before it.
2. **Repository batch.** The batch statement is
   `= ANY(ARRAY(SELECT id … WHERE <condition> ORDER BY <indexed column> LIMIT n))`, and the
   condition's column has an index (a migration if it is missing). Model: `expired-rows-repository.ts`.
   Done: `ORDER BY` names the indexed column, and the index exists in `database/schema.ts`.
3. **Config.** Job variables live in `config/<job>.ts` with a `configError` and their empty-value
   semantics declared (`declareEnv`), registered in
   `app/start/validate-runtime-config.ts`, and in `packages/backend/.env.optional.example`. Done: no
   widely imported config module (`config/auth.ts` and the like) gained an import, and the job's
   `run` throws on `configError` before any work.
4. **Job.** `app/scheduler/jobs/<name>.ts` through `defineJob` (kebab-case name, schedule,
   timeout), wired into `jobs/index.ts`. A job of a feature in `app/features/<name>/` goes in that
   feature's `jobs.ts` instead (only `jobs/index.ts` imports it; `layering.spec.ts`). A job of an optional
   module goes in `app/modules/<name>/jobs.ts`, whose import sits in the
   block under `// @module-imports` of `jobs/index.ts` and whose array is spread in the
   `// @module-slot jobs` slot; `jobs/index.ts` never imports the module's job file itself. Done: the job is in the registry and its `run` passes
   `ctx.checkpoint` and `ctx.dryRun` to the service.
5. **Tests**, every one listed under "Tests" in "Adding a job": the job's unit test, and the PG
   test of the service (cut-off on either side to the minute, batch loop, throwing `checkpoint`,
   dry run, two overlapping runs with `race-barrier.ts`, plan with `enable_seqscan` and
   `enable_sort` off). Done: each item has a test, and each test goes red on a mutation of the
   line it guards (remove the `checkpoint()`, `<` to `<=`, `ORDER BY id`); record the mutations
   in `feature-state/<feat-id>/progress.md`.
6. **Docs**, both locales: the Jobs table and Variables on the scheduler page, `configuration.md`,
   the domain page. Done: `pnpm docs:build && pnpm docs:verify` passes.
7. **Verify.** `make check`; `make test-pg` with both `PG_TEST_URL` and `REDIS_TEST_URL` set,
   recording executed and skipped counts; `job:run <name> --dry-run` on seeded rows, then without
   `--dry-run`. Done: the dry-run `matched` equals the real `changed`, and both are in
   `feature-state/<feat-id>/progress.md` under Evidence of Completion.
