---
name: background-job
description: >
    Adds a job type to the backend job queue (engine in vendor/queue, PostgreSQL store, enqueue and
    registry in app/queue): work run once, reliably and with retries, after a request or another
    job, enqueued with defineAppQueueJob and enqueue(job, payload, { tx }). Use it when the user
    wants something done in the background once (send an email, call a slow API, process an upload),
    to survive a restart, to retry on failure, or to be enqueued in the same transaction as the
    data. Not for periodic work on a schedule: that is the scheduled-job skill.
---

# Background job (queue)

The source of truth is `documentation/en/backend/queue.md` (UA twin:
`documentation/backend/queue.md`), with the queue contract (attempts, claim token, at-least-once
delivery, sensitive payloads) on the same page and the decision in
`docs/adr/0009-job-queue-on-postgres.md`. **Read that page first.** If it and this checklist
disagree, the page and the code win: tell the user the skill is stale. The engine is
`packages/backend/src/vendor/queue/worker.ts` and `packages/backend/src/vendor/queue/job.ts`; the
application side is `packages/backend/src/app/queue/` (`define-queue-job.ts`, `queue-service.ts`,
`jobs/index.ts`). The living model of a full flow is
`packages/backend/src/app/queue/queue-worker.pg.test.ts`.

Queue or schedule: work that happens because something happened (a request, another job) and must
run once → this skill. Work that runs every N minutes or daily over whatever rows qualify → the
`scheduled-job` skill.

## Step 0: Process (AGENTS.md)

The job type is a `feat-XXX` feature of its own: a branch from `origin/dev` whose first commit sets
its row in `feature_list.json` and adds `feature-state/<feat-id>/progress.md`
(`docs/agents/workflow.md`). A new env variable or migration is public backend behaviour: the
pages in `documentation/backend/` and `documentation/en/backend/` change in the same PR.

## Steps

Each step is done when its check holds.

1. **Type.** `defineAppQueueJob({ name, payload, handle, maxAttempts?, timeout?, sensitive?,
dedupeHmac?, backoff? })` in the owner of the work: a feature file, a domain of
   `app/shared/<domain>/`, or `app/modules/<name>/queue-jobs.ts` for an optional module. The name is
   lowercase dotted segments (`email.welcome`); the payload is an ArkType `type({...})` holding only
   what the handler needs (ids rather than whole rows). Done: the module loads (`defineQueueJob`
   checks the name, attempts, timeout and backoff at import).
2. **Registry.** An entry in `app/queue/jobs/index.ts`; a module's array is spread in the
   `// @module-slot queue-jobs` slot and imported in the block under `// @module-imports`, never the
   module's file directly (`layering.spec.ts`). Done: `createQueueWorker` starts (names unique).
3. **Handler.** It calls services, like a controller. Results: nothing → `done`;
   `{ outcome: 'fail', retry: false, code }` for a failure a retry cannot fix (configuration,
   invalid input) → `dead` at once; a throw (`QueueJobError(code)` to name the code) → retried with
   backoff, `dead` on the last attempt. It honours `ctx.signal` in its waits. Done: each outcome
   has a spec.
4. **Idempotence.** Delivery is at least once. The handler checks the current state before its
   side effect (the token still pending, the email not yet sent) or the page and the code comment
   name the possible duplicate. A handler whose result is a change in the database finishes the job
   in the same transaction: `withTransactionResult(tx => … return completeJobIn(ctx, tx))`. Done:
   no database change of the handler outlives a `claim_lost`.
5. **Enqueue.** `enqueue(job, payload, { tx })` where the work arises, inside the caller's
   transaction when the job belongs to its data; `dedupeKey` when a second open job would be a
   duplicate. `{ enqueued: false }` is a normal answer, not an error. Done: a PG test shows a rolled
   back transaction leaves no job.
6. **Personal data.** A raw token, an address or other secret in the payload → `sensitive: true`
   (encrypted, cleared once done or dead, codes only in `last_error` and logs); a dedupe key derived
   from an address → `dedupeHmac: true`. Both need `QUEUE_PAYLOAD_KEYS` / `QUEUE_DEDUPE_KEY`
   (`pnpm --filter backend queue:keys --write`), and `validateRuntimeConfig()` refuses a start
   without them. Done: no log line or `last_error` of the job contains the payload.
7. **Tests.** A spec of the handler (each outcome, the signal); a PG test with the real
   `pgQueueStore` (enqueue in a transaction, then `createQueueWorker(...).runOnce()`), following
   `app/queue/queue-worker.pg.test.ts`. Done: `make test-pg` with `PG_TEST_URL` set, executed and
   skipped counts recorded in `feature-state/<feat-id>/progress.md`.
8. **Docs**, both locales: the domain page says what is enqueued, when, and what a duplicate or a
   dead job means for the user; a new variable goes in `configuration.md`. Done:
   `pnpm docs:build && pnpm docs:verify` passes.
9. **Verify.** `make check`; by hand, a run with the worker on (`make dev`) where the job reaches
   `done` in the `jobs` table, and a failing run that retries and ends `dead`. Done: both are in
   `feature-state/<feat-id>/progress.md` under Evidence of Completion.
