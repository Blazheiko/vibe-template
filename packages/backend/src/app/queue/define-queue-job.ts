import {
    defineQueueJob,
    type AnyQueueJob,
    type QueueJob,
    type QueueJobDefinition,
} from '#vendor/queue/job.js'

import type { QueueExecutor } from './queue-repository.js'

// A queue job of this application: its handler's `ctx.completeIn(tx)` takes a Drizzle
// transaction (or the database), the executor of the `jobs` table.

export type AppQueueJob<P> = QueueJob<P, QueueExecutor>
export type AnyAppQueueJob = AnyQueueJob<QueueExecutor>

export const defineAppQueueJob = <P>(
    definition: QueueJobDefinition<P, QueueExecutor>,
): AppQueueJob<P> => defineQueueJob(definition)
