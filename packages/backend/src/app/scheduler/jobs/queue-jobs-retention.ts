import { nowUnixMs } from 'shared/brand'
import queueConfig from '#config/queue.js'
import {
    queueRetentionService,
    type PurgeQueueJobsOptions,
} from '#app/queue/queue-retention-service.js'
import type { PurgeCounts } from '#vendor/utils/db/purge-counts.js'

import { defineJob, type Job } from '#vendor/scheduler/job.js'

// Deletes finished queue jobs: done ones older than QUEUE_DONE_RETENTION_DAYS, dead ones older
// than QUEUE_DEAD_RETENTION_DAYS (documentation/backend/queue.md).

const DAY_MS = 24 * 60 * 60 * 1000

export interface QueueJobsRetentionDeps {
    doneRetentionDays: number
    deadRetentionDays: number
    batchSize: number
    /** An unreadable variable: `job:run` skips the startup check, so the job refuses too. */
    configError: string | null
    now: () => number
    purge: (options: PurgeQueueJobsOptions) => Promise<PurgeCounts>
}

export function createQueueJobsRetentionJob(deps: QueueJobsRetentionDeps): Job {
    return defineJob({
        name: 'queue-jobs-retention',
        schedule: { dailyAt: '05:00' },
        timeout: '10m',
        async run(ctx) {
            if (deps.configError !== null) {
                throw new Error(`Invalid queue configuration: ${deps.configError}`)
            }
            // Once per run: every batch deletes against the same instants.
            const now = deps.now()
            const doneBefore = new Date(now - deps.doneRetentionDays * DAY_MS)
            const deadBefore = new Date(now - deps.deadRetentionDays * DAY_MS)
            ctx.logger.info(
                { doneBefore: doneBefore.toISOString(), deadBefore: deadBefore.toISOString() },
                'purging finished queue jobs before',
            )
            return await deps.purge({
                doneBefore,
                deadBefore,
                dryRun: ctx.dryRun,
                checkpoint: ctx.checkpoint,
                batchSize: deps.batchSize,
            })
        },
    })
}

export const queueJobsRetentionJob = createQueueJobsRetentionJob({
    doneRetentionDays: queueConfig.doneRetentionDays,
    deadRetentionDays: queueConfig.deadRetentionDays,
    batchSize: queueConfig.purgeBatchSize,
    configError: queueConfig.configError,
    now: nowUnixMs,
    purge: (options) => queueRetentionService.purge(options),
})
