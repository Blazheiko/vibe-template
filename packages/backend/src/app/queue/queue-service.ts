import { prepareJobRow } from '#vendor/queue/payload.js'
import type { QueueJobRowId } from '#app/shared/domain/ids.js'

import type { AppQueueJob } from './define-queue-job.js'
import { queueDedupeHmacKey, queueSecretBox } from './queue-keys.js'
import {
    findJobForRetry,
    insertJob,
    requeueDeadJob,
    type QueueExecutor,
} from './queue-repository.js'

// Puts a job in the queue. With `tx` the row belongs to the caller's transaction: a rollback
// leaves no job, a commit makes it visible to the workers. enqueue always writes, whether this
// process runs a worker or not (QUEUE_ENABLED).

export interface EnqueueOptions {
    /** The caller's transaction (or any executor of the jobs table); the database when omitted. */
    tx?: QueueExecutor
    /** Not before this instant (the database clock decides when it is due); now when omitted. */
    runAt?: Date
    /**
     * At most one open (pending or running) job of this type per key, at most 200 characters.
     * Hashed with QUEUE_DEDUPE_KEY when the job is `dedupeHmac` (a key derived from personal data).
     * Pass a normalised value (an email trimmed and lowercased): the key is compared as given.
     */
    dedupeKey?: string
}

export type EnqueueResult = { enqueued: true; id: QueueJobRowId } | { enqueued: false }

/**
 * Validates the payload (a refused payload throws: a bug of the caller), seals it when the job is
 * sensitive and inserts the row. An open job with the same dedupe key → `{ enqueued: false }`,
 * neither a throw nor a Result.err, so the caller's transaction is not rolled back by a duplicate.
 */
export async function enqueue<P>(
    job: AppQueueJob<P>,
    payload: P,
    options: EnqueueOptions = {},
): Promise<EnqueueResult> {
    const row = prepareJobRow(job, payload, {
        box: queueSecretBox(),
        dedupeHmacKey: queueDedupeHmacKey(),
        dedupeKey: options.dedupeKey,
    })
    const id = await insertJob(row, options.runAt ?? null, options.tx)
    return id === null ? { enqueued: false } : { enqueued: true, id }
}

export type RetryDeadJobResult =
    | { status: 'requeued'; name: string }
    | { status: 'not_found' }
    | { status: 'not_dead'; current: string }
    /** A sensitive job's payload was cleared when it died: the action that created it is repeated. */
    | { status: 'payload_cleared'; name: string }

/** `queue:retry <id>`: a dead job of a plain type back to `pending`, its attempts from zero. */
export async function retryDeadJob(id: QueueJobRowId): Promise<RetryDeadJobResult> {
    const row = await findJobForRetry(id)
    if (row === null) return { status: 'not_found' }
    if (row.status !== 'dead') return { status: 'not_dead', current: row.status }
    if (row.sensitive || !row.hasPayload) return { status: 'payload_cleared', name: row.name }
    if (!(await requeueDeadJob(id))) {
        const now = await findJobForRetry(id)
        return now === null ? { status: 'not_found' } : { status: 'not_dead', current: now.status }
    }
    return { status: 'requeued', name: row.name }
}
