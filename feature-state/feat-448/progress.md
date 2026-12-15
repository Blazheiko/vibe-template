# feat-448 — Черга задач на PG: двигун + ADR

Spec: `docs/plan/template-simplification-f5-tasks.md`, section "feat-448".

## State

- 2026-12-15: started on `origin/dev` @ a0e4bc83. `./init.sh`: format, typecheck, lint, bundle
  graph, cold start, drift, frontend (150/2071) and landing (6/103) green; the backend run showed
  one failed file only because this session moved `secret-box.spec.ts` while that run was going
  (310 files / 4425 tests passed). Not a baseline failure; every later `make check` is green.
- 2026-12-15: implementation, tests, docs done; draft PR to `dev`, awaiting code review and review
  fixes. The "Mark done" archive commit is not made.
- 2026-12-15: review fixes (independent review of PR #1284, no blocker) on the same branch; see
  "Review fixes" below. Still a draft.

## What changed

- **Secret box** moved to `vendor/utils/crypto/secret-box.ts` (generic `SecretKey`), with the shared
  key-list parser `vendor/utils/crypto/key-list.ts` (`parseKeyList`, `decodeKey`). MFA uses it
  (`MfaEncryptionKey = SecretKey`); separate commit, MFA tests green.
- **`vendor/queue`** (no SQL, no `database/`, no `app/`): `job.ts` (`defineQueueJob`,
  `QueueJobError`, closed error codes, `QueueJobContext` with `completeIn` / `extend`), `store.ts`
  (`QueueStore<TExecutor>`: `reap`, `claim`, `complete`, `retry`, `kill`, `extend`,
  `countPendingOutside`), `payload.ts` (seal/open with AAD = name, `prepareJobRow`, HMAC dedupe),
  `backoff.ts`, `worker.ts` (`createQueueWorker({ store, jobs, concurrency, pollMs, … })`: `start`,
  `stop({ abort? })`, `runOnce`).
- **`app/queue`**: `queue-repository.ts` (`pgQueueStore`, `insertJob`, purge and retry SQL; the
  database clock in SQL), `queue-service.ts` (`enqueue(job, payload, { tx?, runAt?, dedupeKey? })`,
  `retryDeadJob`), `define-queue-job.ts` (`defineAppQueueJob`, `completeJobIn`), `queue-keys.ts`,
  `queue-config-check.ts`, `queue-retention-service.ts`, `app-queue-worker.ts`
  (`createAppQueueWorker`, `startAppQueueWorker`), registry `jobs/index.ts` with
  `// @module-slot queue-jobs` (new `ASSEMBLY_POINTS` entry).
- **Table `jobs`**, migration `20261215100042_queue_jobs` (drizzle-kit, folder format); the partial
  indexes of the spec; CHECKs on status, attempts, running ⇔ claim + lock, key id ⇒ sealed payload.
- **Server**: `stopServer()` sets `stopping`; a new request on a keep-alive connection gets 503
  `service_unavailable` + `Connection: close`; answers sent while stopping close their connection;
  `drainHttp(timeoutMs)` and `httpRequestsInFlight()`.
- **Stop order** in `vendor/start/shutdown.ts` (`createShutdown`), wired in `src/index.ts`:
  `stopHandler` (… `stopServer`) → `drainHttp(SHUTDOWN_HTTP_DRAIN_MS)` → `queueWorker.stop()` →
  WS drain + flush → pools. Uncaught exception: no drain, `stop({ abort: true })`, exit 1.
- **Config**: `config/queue.ts` (`QUEUE_ENABLED`, `QUEUE_CONCURRENCY`, `QUEUE_POLL_MS`,
  `QUEUE_PAYLOAD_KEYS`, `QUEUE_DEDUPE_KEY`, `QUEUE_DONE_RETENTION_DAYS`, `QUEUE_DEAD_RETENTION_DAYS`,
  `QUEUE_PURGE_BATCH_SIZE`), `config/shutdown.ts` (`SHUTDOWN_HTTP_DRAIN_MS`); `validateRuntimeConfig`
  checks both and requires the keys in production-like or for a sensitive / HMAC-dedupe job.
- **Scheduler job** `queue-jobs-retention` (daily 05:00 UTC).
- **CLIs**: `queue:keys` (`--write`, `--rotate`, `--check`), `queue:retry <id>`; make targets
  `queue-keys`, `queue-retry`.
- **Key provisioning**: `.env.example` (`QUEUE_ENABLED=true`, both keys empty), env-init, new-project
  (and its message), prod-smoke, `docker-compose-prod.yml` (`${…:?…}`), `.env.prod.example`,
  `.env.optional.example`; env-init and new-project tests updated.
- **Docs**: ADR 0009; `documentation/backend/queue.md` + en; database (table), configuration,
  scheduler (retention + "queue or schedule"), request-lifecycle, deployment (stop order,
  `stop_grace_period` 25s), index trees, architecture (dirs + slot), reference scripts/make; skill
  `.claude/skills/background-job`; GLOSSARY.

## Decisions / deviations from the spec

- **Retry delay, not `run_at`**: the engine computes the backoff (jitter with an injected `random`)
  and passes `delayMs`; the store writes `run_at = <db now> + delay`. Same intent (backoff in
  `vendor/queue`, the DB clock in SQL) without app/DB clock skew, so no injected clock is needed.
- **`invalid_payload` added to the closed codes**: a payload that no longer opens (another job's
  ciphertext, a dropped key) or fails the schema is `dead` at once (a retry cannot fix it).
- **Handler result**: `undefined | { outcome: 'done', note? } | { outcome: 'fail', retry: false,
code }`; feat-449's `skipped_stale` / `no_account` are `done` with a `note`.
- **`completeIn`** returns `{ ok: true } | { ok: false, reason: 'claim_lost' }` (vendor has no
  AppResult); `completeJobIn(ctx, tx)` in `app/queue` maps it to `Result.err(conflict('claim_lost'))`
  for `withTransactionResult`. After a lost claim the handler is still awaited (it is rolling
  back), bounded by its timeout.
- **HMAC dedupe** is declared on the type (`dedupeHmac: true`); `enqueue(..., { dedupeKey })` then
  stores the HMAC. `validateRuntimeConfig` reads the registry for `sensitive` / `dedupeHmac`.
- **`extend(ms)`** is on `ctx` (moves the timeout and the lock); the engine never extends by itself.
- **Attempts left by a shutdown** stay `running` for the reap (no write), as the spec says.
- **No keys derived from APP_KEY** in dev (unlike MFA): not needed while no sensitive job exists;
  env-init generates real keys.
- **`template-add.test.mjs`**: in a project made from base + every module, a base migration after
  the module migrations differs only in `prevIds` of its snapshot; the test accepts that.
- **AGENTS.md** not edited (it lists the skills): adding `background-job` there is left to the owner.
- **`scripts/prod-local.sh` / `live-e2e.mjs`** build no environment of their own (`APP_ENV=local`,
  `.env`): unchanged.

## Evidence of Completion

- `make check`: exit 0 — backend 322 files / 4509 tests, frontend 150 / 2071, landing 6 / 103,
  shared 177, documentation 51, root scripts 256; cold start 143.1 KB / 147.5 KB; no schema drift.
  (One run timed out once on `auth-service.contract.spec.ts` under load — 97/97 alone, green on
  the rerun.)
- `make test-pg` (PG 16 pgvector on :5440, `PG_TEST_URL` + `REDIS_TEST_URL`): 85 files, 777 tests,
  0 skipped (baseline 750; +27 queue tests).
- `make test-redis` (Redis 7 on :6390): 26 files, 259 tests, 0 skipped.
- `pnpm docs:build && pnpm docs:verify`: passed; the new anchors checked in `dist`.
- `make prod-smoke`: every check passed (production mode with the new required keys).
- Golden path by hand (real PG): a job failing twice through `createAppQueueWorker` +
  `pgQueueStore`; the `jobs` row went pending/0 → pending/1 `handler_error: demo failure 1` →
  pending/2 → done/3, `last_error` NULL, `finished_at` set. Real server
  (`node --import tsx src/index.ts`): `Listening` → `Queue: worker started`; `/api/ping` 200;
  SIGTERM → `server stop type: SIGTERM` → `Queue: worker stopped`, exit 0; the scheduler ran
  `queue-jobs-retention` (ok, 0 rows). With `QUEUE_ENABLED=false`: one log line, no worker.
  `env-init` on a fresh `.env.example` writes `QUEUE_ENABLED=true`, `QUEUE_PAYLOAD_KEYS=k1:…`,
  `QUEUE_DEDUPE_KEY=…`.
- Not run: `make setup` on a full clean clone (env-init checked alone), the base profile's
  `make check`, a real `docker stop` of a busy server.

## Review fixes (PR #1284 review)

1. **Unknown payload key no longer kills a sensitive job.** `openPayload` throws `key_unavailable`
   (new closed code) when the box is missing or lacks the row's key id (`SecretBox.hasKey`);
   the worker releases the row to `pending` without counting the attempt (new store transition
   `release`, `attempts - 1`), payload kept. `invalid_payload` stays for a ciphertext that does not
   open with its key (AAD, tamper) and schema mismatch. Two-step rotation (`k1,k2` everywhere, then
   `k2,k1`) in the queue page (uk + en) and ADR 0009. PG test: a k2-only worker releases a k1 job,
   a k1 worker then runs it (attempts 1).
2. **`enqueue`/`completeIn` take `DbExecutor`.** `insertJob` and `complete` use the Drizzle builder
   (`onConflictDoNothing({ target: [name, dedupe_key], where })`, clock expressions as values);
   `QueueExecutor = DbExecutor`. PG test passes a `DbExecutor` through a service-style function.
3. **Pause at the start of a stop.** `QueueWorker.pause()`; `createShutdown` calls `pauseQueue`
   first (both paths); the bounded wait stays at `stop()`. Docs updated.
4. **`stop_grace_period: 25s`** on the app service of `docker-compose-prod.yml` and
   `docker-compose.yml`; deployment page says so.
5. **`fail` after a committed `completeIn`** → `done` (no late-result warning). Spec added.
6. **A claim that lands after `pause()`/`stop()`** (abort included) starts no handler; the row is
   released without counting the attempt. Spec added.
7. **Dedupe key over 200 characters** throws in `prepareJobRow` before SQL. Spec added.
8. **`QUEUE_CONCURRENCY` capped at half the pool** (`DB_POOL_MAX` = 10 now a named constant;
   max 5). Documented (queue, configuration, `.env.example`, `.env.optional.example`).
9. **Deterministic parallel-claim test**: both claims queue behind a table lock released after
   `waitForLockWaiters(2)`; every row ends with attempts 1. Removing `FOR UPDATE SKIP LOCKED`
   makes it fail (30 ids for 15 distinct), checked.

- Nits: the store header names `queue-repository.ts`; a failing reap is logged and the pass still
  claims (spec); `enqueue` / `hmacDedupeKey` / the queue page say the caller normalises the key.

**Evidence after the fixes:** `make check` exit 0 — backend 322 files / 4516 tests, frontend
150 / 2071, landing 6 / 103, shared 177, documentation 51, root scripts 256; no drift; cold start
143.1 / 147.5 KB. `make test-pg` 85 files / 779 tests, 0 skipped. `make test-redis` 26 / 259,
0 skipped. `pnpm docs:build && pnpm docs:verify` passed.
