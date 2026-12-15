import { Result } from 'better-result'

import {
    defineQueueJob,
    type AnyQueueJob,
    type QueueJob,
    type QueueJobContext,
    type QueueJobDefinition,
} from '#vendor/queue/job.js'
import { conflict, type AppResult } from '#app/shared/errors/errors.js'

import type { QueueExecutor } from './queue-repository.js'

// A queue job of this application: its handler's `ctx.completeIn(tx)` takes a Drizzle
// transaction (or the database), the executor of the `jobs` table.

export type AppQueueJob<P> = QueueJob<P, QueueExecutor>
export type AnyAppQueueJob = AnyQueueJob<QueueExecutor>

export const defineAppQueueJob = <P>(
    definition: QueueJobDefinition<P, QueueExecutor>,
): AppQueueJob<P> => defineQueueJob(definition)

/**
 * `ctx.completeIn(tx)` as an AppResult, for a handler that runs its transaction with
 * withTransactionResult: an attempt taken over → Result.err(conflict('claim_lost')), and every
 * change of the transaction rolls back with it.
 */
export async function completeJobIn(
    ctx: QueueJobContext<QueueExecutor>,
    tx: QueueExecutor,
): Promise<AppResult<void>> {
    const done = await ctx.completeIn(tx)
    return done.ok ? Result.ok(undefined) : Result.err(conflict('claim_lost'))
}
