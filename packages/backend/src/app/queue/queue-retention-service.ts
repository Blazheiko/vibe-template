import { noCheckpoint, type Checkpoint } from '#vendor/utils/db/checkpoint.js'
import type { PurgeCounts } from '#vendor/utils/db/purge-counts.js'

import { countPurgeable, purgeFinishedBatch } from './queue-repository.js'

// Deletes finished queue jobs: `done` ones finished before `doneBefore`, `dead` ones before
// `deadBefore` (a dead job is kept longer, for a look and a `queue:retry`). Running and pending
// rows are never touched.

export interface PurgeQueueJobsOptions {
    doneBefore: Date
    deadBefore: Date
    /** Count only: `matched` is the number of such jobs, `changed` is 0. */
    dryRun: boolean
    /** Called immediately before every query; throws to stop between batches. */
    checkpoint?: Checkpoint
    batchSize: number
}

export const queueRetentionService = {
    async purge(options: PurgeQueueJobsOptions): Promise<PurgeCounts> {
        const checkpoint = options.checkpoint ?? noCheckpoint
        const passes = [
            ['done', options.doneBefore],
            ['dead', options.deadBefore],
        ] as const
        if (options.dryRun) {
            let matched = 0
            for (const [status, before] of passes) {
                checkpoint()
                matched += await countPurgeable(status, before)
            }
            return { matched, changed: 0 }
        }
        let changed = 0
        for (const [status, before] of passes) {
            for (;;) {
                checkpoint()
                const deleted = await purgeFinishedBatch(status, before, options.batchSize)
                changed += deleted
                if (deleted < options.batchSize) break
            }
        }
        return { matched: changed, changed }
    },
}
