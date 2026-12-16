---
sidebar:
    group: backend
    order: 255
---

# Job queue

The queue runs work "once, but reliably": a job is put in the `jobs` table (in the same transaction as the data when needed), and a worker in the `app` process takes it, runs it and retries it with a growing delay until its attempts run out. A job survives a restart: it lives in PostgreSQL, not in memory. Decision and alternatives: [ADR 0009](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0009-job-queue-on-postgres.md). The engine is [`vendor/queue`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/vendor/queue); the PostgreSQL adapter, `enqueue` and the registry are [`app/queue`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/queue).

The registered types are the mails of the application: `auth.password-reset-request`, `email.password-reset`, `email.verify-registration`, `email.verify-link`, `email.notice` in the base and `oauth.verify-link` of the `oauth` module (the `queue-jobs` slot). What each does and what its duplicate or `dead` means for the user: [Mail → Mails through the queue](/en/backend/mail#mails-through-the-queue).

::: warning Before the first start
Every mail job is `sensitive` and the password reset request hashes its dedupe key, so `QUEUE_PAYLOAD_KEYS` and `QUEUE_DEDUPE_KEY` are now required in development too: an existing `packages/backend/.env` without them does not start (the startup error names the command); `make env` or `make queue-keys ARGS=--write` adds them (see [Keys](#keys)). An existing database also needs `make db-migrate`: the `jobs` table comes with the `…_queue_jobs` migration, and without it every enqueue fails and no mail goes out.
:::

## Queue or schedule

|                      | Queue (`app/queue`)                                        | [Scheduler](/en/backend/scheduler) (`app/scheduler`) |
| -------------------- | ---------------------------------------------------------- | ---------------------------------------------------- |
| What starts a job    | `enqueue(...)` from code (a request, another job)          | the schedule (`every`, `dailyAt`)                    |
| How many times       | once per enqueue, retried up to `maxAttempts`              | every time the schedule says                         |
| Job data             | a payload (JSON, checked by a schema; encrypted if needed) | none: the job finds its rows itself                  |
| Replica coordination | the `jobs` row: `FOR UPDATE SKIP LOCKED`, `claim_token`    | the Redis lease `sched:lease:<name>`                 |
| Example              | send a password reset email                                | delete expired tokens                                |

## A queue job

```ts
import { type } from '@arktype/type'
import { defineAppQueueJob } from '#app/queue/define-queue-job.js'
import { QueueJobError } from '#vendor/queue/job.js'

export const welcomeEmailJob = defineAppQueueJob({
    name: 'email.welcome', // segments joined by dots, unique in the registry
    payload: type({ userId: 'string', to: 'string.email' }),
    maxAttempts: 5, // attempts in all, the first included (1…100, default 5)
    timeout: '30s', // the attempt is aborted after it (default 1m, at most 1h)
    sensitive: false, // true: the payload is encrypted and cleared once done/dead
    backoff: { base: '5s', max: '10m' }, // the retry delay (the default)
    async handle(payload, ctx) {
        const sent = await mailer.send(payload.to, { signal: ctx.signal })
        if (sent === 'not_configured') {
            return { outcome: 'fail', retry: false, code: 'mail_not_configured' } // dead at once
        }
        if (sent === 'transport_down') throw new QueueJobError('transport_error') // retried
        return undefined // done
    },
})
```

The type is added to the registry [`app/queue/jobs/index.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/queue/jobs/index.ts); a module adds its types at the `// @module-slot queue-jobs` slot through `app/modules/<name>/queue-jobs.ts` (its import in the block under `// @module-imports`). Names are unique: `createQueueWorker` checks it at startup. A type that is not in the registry (a module turned off, a rolling deploy) is never claimed: its `pending` rows wait, and the worker logs their count at startup.

**What a handler returns:**

- nothing or `{ outcome: 'done', note? }` → `done` (`note`, such as `skipped_stale`, is logged);
- `{ outcome: 'fail', retry: false, code }` → `dead` at once, `code` in `last_error`;
- a throw → a failure that is retried after `base · 2^(attempt−1)` (at most `max`, spread ±20 %), and `dead` on the last attempt. `QueueJobError(code)` names the code; otherwise `handler_error`, and a timeout is `timeout`.

**The context `ctx`:** `id`, `attempt` (1…`maxAttempts`), `maxAttempts`, `signal` (timeout, lost attempt, a stop that does not wait), `logger`, `completeIn(tx)`, `extend(ms)`.

### Transactional completion

A handler whose result is a change in the database (a token issued, a child job enqueued) finishes the job in the same transaction. `ctx.completeIn(tx)` writes `done` only while the attempt is still this worker's; otherwise `{ ok: false, reason: 'claim_lost' }`, and the transaction must roll back. With `withTransactionResult`, `completeJobIn(ctx, tx)` does it, returning `Result.err(conflict('claim_lost'))`:

```ts
await withTransactionResult(async (tx) => {
    await tokenRepository.create(..., tx)
    await enqueue(childJob, payload, { tx })
    return completeJobIn(ctx, tx) // claim_lost → everything rolls back
})
```

After the commit the job is `done`: a worker crash right after it causes no retry, and an attempt taken over before the commit leaves no change.

## Enqueueing

```ts
import { enqueue } from '#app/queue/queue-service.js'

const result = await enqueue(welcomeEmailJob, { userId, to }, { tx, dedupeKey: userId })
// { enqueued: true, id } | { enqueued: false }
```

- **`tx`**: the caller's transaction (or any executor of the table): a rollback leaves no job, a commit makes it visible to the workers. Without `tx`, a statement of its own.
- **`runAt`**: not before this instant (the database clock decides when it is due).
- **`dedupeKey`**: at most one open (`pending` or `running`) job of this type with this key. A key has at most 200 characters (a longer one throws before any SQL) and is compared as given, so pass a normalised value (an address trimmed and lowercased, as `normalizeEmail` does). A duplicate answers `{ enqueued: false }`: neither a throw nor a `Result.err`, so it does not roll the caller's transaction back. Different types with the same key do not collide. Once `done` or `dead` the key is cleared and can be enqueued again. A key derived from personal data (an address) is marked by the type with `dedupeHmac: true`: the table keeps its HMAC-SHA-256 with `QUEUE_DEDUPE_KEY`, not the address.
- The payload is checked against the type's schema (a mismatch throws: a bug of the caller) and again before every handler call.
- `enqueue` always writes, whatever `QUEUE_ENABLED` is in this process.

## How the worker runs

The worker starts in `index.ts` after the server listens (when `QUEUE_ENABLED`; otherwise one log line). Every pass:

1. **Reap.** Rows `running` with `locked_until` in the past (the worker crashed or hung), of any type, go back to `pending` after 1 s or, with no attempt left, become `dead` with `abandoned`, without a handler call.
2. **Claim.** Up to `QUEUE_CONCURRENCY − active` due `pending` rows of registered types, oldest `run_at` first, `FOR UPDATE SKIP LOCKED` (two workers never take one row and never wait for each other). The claim increments `attempts`, issues a new `claim_token` and sets `locked_until = now + timeout_ms + 10 s`.
3. **Run.** Each job under its own timeout (the row's `timeout_ms`): `signal` fires at the timeout, before `locked_until` ends, so the margin is left for writing the result.

A full batch: the next pass as soon as a slot frees; otherwise a pause of `QUEUE_POLL_MS`.

**Owner of the attempt.** Every transition out of `running` (`done`, retry, `dead`, `extend`) is `UPDATE … WHERE id = $id AND status = 'running' AND claim_token = $token`. 0 rows means the reap already returned the attempt and another worker may have claimed it: the result is discarded, one `warn` "late result", the engine changes nothing.

**Counting attempts.** `attempts` grows only in the claim, so `1 ≤ attempts ≤ max_attempts`: with `maxAttempts: 1` the handler runs exactly once, with `3` three times. An attempt that died with its worker is counted.

**Time.** Every instant is a `timestamp` without time zone in UTC from the database clock in the statement itself, `(clock_timestamp() AT TIME ZONE 'UTC')`, not `now()` (fixed at the start of the transaction). The engine computes the retry delay, the database the `run_at`.

### At-least-once delivery

An old handler may perform its side effect after its attempt was taken over, and a failure between the side effect and the `done` write causes a retry. `claim_token` protects the **state of the job**, not external effects. A handler is idempotent (checks the state before acting) or documents the possible duplicate.

## Sensitive payloads

A type with `sensitive: true` (a raw token, an address):

- the payload is encrypted by the shared secret box ([`vendor/utils/crypto/secret-box.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/crypto/secret-box.ts), AES-256-GCM, the same as for the TOTP secrets) with the type name as associated data: the table holds `payload = {"v": 1, "ct": "<base64 iv|tag|ciphertext>"}`, the key id in `payload_key_id`. A ciphertext moved into a job of another type does not decrypt (`dead`, `invalid_payload`);
- on `done` and `dead`, `payload` and `payload_key_id` become `NULL`; such a `dead` job cannot be retried by hand: repeat the action that created it;
- `last_error` and the logs hold only a code of a closed list: `transport_error`, `mail_not_configured`, `invalid_message`, `invalid_payload`, `timeout`, `abandoned`, `handler_error`, `key_unavailable`, and the job id. The text of the exception (an SMTP error can repeat the address) is written nowhere. For plain types `last_error` is the code and the message through `scrub-error`.

### Keys

- **`QUEUE_PAYLOAD_KEYS`**: a list in the format of `MFA_ENCRYPTION_KEYS`: `k2:<base64 of 32 bytes>,k1:<base64 of 32 bytes>`. The first encrypts, all decrypt (the same parser, [`key-list.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/crypto/key-list.ts)). The old keys stay while jobs sealed with them exist (`SELECT payload_key_id, count(*) FROM jobs WHERE payload_key_id IS NOT NULL GROUP BY 1`).
- **Rotation in two steps** when several processes run (replicas, a rolling deploy): (1) deploy everywhere the list with the new key **last**, `k1:…,k2:…`: it seals nothing yet, but every process can already read it; (2) once every process runs that, deploy `k2:…,k1:…`. `queue:keys --rotate` prints the list of step 2; for step 1 put the new key at the end. A process that takes a job sealed with a key it lacks does not kill it: the row goes back to `pending` (`last_error = key_unavailable`, the attempt not counted, the payload kept) for a process that holds the key, with a `warn` naming the key id.
- **`QUEUE_DEDUPE_KEY`**: one key (base64 of 32 bytes) for the HMAC of dedupe keys. It does not depend on the rotation of `QUEUE_PAYLOAD_KEYS`, so a job enqueued before a rotation still turns away its duplicate. Not rotated: change it only while no job is `pending` or `running`.
- Both are required in a production-like environment and as soon as the registry has a `sensitive` type or a type with `dedupeHmac`, whatever `QUEUE_ENABLED` is (a process without a worker still encrypts payloads and computes HMACs); `validateRuntimeConfig()` checks it.

```sh
pnpm --filter backend queue:keys            # print new values for the keys not set yet
pnpm --filter backend queue:keys --write    # write them to packages/backend/.env
pnpm --filter backend queue:keys --rotate --write  # a new QUEUE_PAYLOAD_KEYS key first
pnpm --filter backend queue:keys --check    # validate both
```

`make env` and `make new-project` generate both keys for a new `.env`; in an existing `.env` `make env` adds only the queue keys that are missing or empty and changes nothing else (or run `queue:keys --write`).

## The `jobs` table

Migration [`…_queue_jobs`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/drizzle/migrations), schema: `jobs` in [`database/schema.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/schema.ts). Columns and indexes: [Database](/en/backend/database#job-queue-jobs).

```text
pending ──claim──▶ running ──done──▶ done
   ▲                  │
   └──retry / reap────┤
                      └──fail / last attempt / reap of the last──▶ dead
```

## Stopping

`SIGTERM`/`SIGINT`/`SIGHUP` ([`vendor/start/shutdown.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/shutdown.ts)):

1. `queueWorker.pause()`: the worker claims no more jobs (the running ones go on); a job whose claim lands after the pause goes back to `pending` without counting the attempt.
2. `stopServer()` closes the listening socket and the WebSockets. A new request on an already open keep-alive connection gets `503` and the connection closed.
3. `drainHttp(SHUTDOWN_HTTP_DRAIN_MS)` waits for the requests already running (up to 5 s by default): they still enqueue and answer, and the connection closes with the answer. Those unfinished at the bound: one `warn` with the count.
4. `queueWorker.stop()`: the active jobs get up to 5 s to finish and write their state; the unfinished stay `running` and the reap returns them once `locked_until` passes.
5. The PostgreSQL and Redis pools close.

An uncaught exception: the pause, no HTTP drain, the worker stops at once and aborts the active jobs (the reap returns them), the process exits with 1.

## Manual retry and retention

- `pnpm --filter backend queue:retry <id>` (`make queue-retry ARGS=<id>`) puts a `dead` job of a plain type back to `pending`, its attempts from zero. A `sensitive` one is refused: its payload was cleared; repeat the action that created it.
- The scheduler job [`queue-jobs-retention`](/en/backend/scheduler#jobs) deletes daily at 05:00 UTC `done` jobs older than `QUEUE_DONE_RETENTION_DAYS` and `dead` ones older than `QUEUE_DEAD_RETENTION_DAYS`. It never touches `pending` and `running`.

## Variables

| Variable                    | Default | Description                                                                                                                                                                 |
| --------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `QUEUE_ENABLED`             | `true`  | Whether this process runs the worker. `enqueue` always writes; with `false` jobs wait for a process that runs one.                                                          |
| `QUEUE_CONCURRENCY`         | `4`     | Jobs this process runs at once (1…5): a job holds a connection of the main pool (10) while it writes, so the queue takes at most half and the rest stays for HTTP requests. |
| `QUEUE_POLL_MS`             | `1000`  | Pause between passes that found no due job, ms (100…60000).                                                                                                                 |
| `QUEUE_PAYLOAD_KEYS`        | empty   | Encryption keys of `sensitive` payloads (see [Keys](#keys)).                                                                                                                |
| `QUEUE_DEDUPE_KEY`          | empty   | HMAC key of personal dedupe keys (see [Keys](#keys)).                                                                                                                       |
| `QUEUE_DONE_RETENTION_DAYS` | `7`     | Days a `done` job is kept (1…3650).                                                                                                                                         |
| `QUEUE_DEAD_RETENTION_DAYS` | `30`    | Days a `dead` job is kept (1…3650).                                                                                                                                         |
| `QUEUE_PURGE_BATCH_SIZE`    | `1000`  | Rows one DELETE of `queue-jobs-retention` removes (1…10000).                                                                                                                |
| `SHUTDOWN_HTTP_DRAIN_MS`    | `5000`  | How long a graceful stop waits for the HTTP requests in flight, ms (0…60000).                                                                                               |

Read by [`config/queue.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/queue.ts) and [`config/shutdown.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/shutdown.ts); an invalid value stops the startup with `Invalid queue configuration: ...` (for `SHUTDOWN_HTTP_DRAIN_MS`, `Invalid shutdown configuration: ...`).

## Adding a job type

Step by step: the skill [`.claude/skills/background-job`](https://github.com/Blazheiko/vibe-template/blob/main/.claude/skills/background-job/SKILL.md):

1. `defineAppQueueJob` in a file of the feature or of `app/shared/<domain>/` (the handler calls services, like a controller); a module's type goes in `app/modules/<name>/queue-jobs.ts`.
2. An entry in the registry `app/queue/jobs/index.ts` (or the module's `queue-jobs` slot).
3. `enqueue(job, payload, { tx })` where the work arises; `sensitive` / `dedupeHmac` for personal data.
4. The handler is idempotent or documents the duplicate; database changes go through `completeIn(tx)`.
5. Tests: a spec of the handler (`done` / `fail` / throw results) and a PG test of the enqueue in a transaction.
6. The domain page documented in both locales.
