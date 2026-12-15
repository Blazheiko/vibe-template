import { describe, expect, it, vi } from 'vitest'

import type { JobContext } from '#vendor/scheduler/job.js'
import { createQueueJobsRetentionJob } from './queue-jobs-retention.js'

// The job computes both cut-offs once and hands the scheduler's checkpoint and dry-run flag to
// the service. The deletes are in app/queue/queue-retention.pg.test.ts.

const DAY = 24 * 60 * 60 * 1000
const NOW = Date.parse('2026-12-15T05:00:00Z')

const context = (dryRun: boolean): JobContext => ({
    signal: new AbortController().signal,
    checkpoint: vi.fn(),
    slot: NOW,
    dryRun,
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
})

const deps = (purge = vi.fn()) => ({
    doneRetentionDays: 7,
    deadRetentionDays: 30,
    batchSize: 50,
    configError: null,
    now: () => NOW,
    purge,
})

describe('queue-jobs-retention job', () => {
    it('runs daily at 05:00 UTC with a 10 minute timeout', () => {
        const job = createQueueJobsRetentionJob(deps())
        expect(job.name).toBe('queue-jobs-retention')
        expect(job.schedule).toEqual({ dailyAt: '05:00' })
        expect(job.timeoutMs).toBe(10 * 60 * 1000)
    })

    it.each([false, true])(
        'purges done and dead jobs by their own retention (dryRun %s)',
        async (dryRun) => {
            const purge = vi.fn().mockResolvedValue({ matched: 2, changed: dryRun ? 0 : 2 })
            const job = createQueueJobsRetentionJob(deps(purge))
            const ctx = context(dryRun)

            const result = await job.run(ctx)

            expect(purge).toHaveBeenCalledWith({
                doneBefore: new Date(NOW - 7 * DAY),
                deadBefore: new Date(NOW - 30 * DAY),
                dryRun,
                checkpoint: ctx.checkpoint,
                batchSize: 50,
            })
            expect(result).toEqual({ matched: 2, changed: dryRun ? 0 : 2 })
        },
    )

    it('refuses to run on a configuration error, deleting nothing', async () => {
        const purge = vi.fn()
        const job = createQueueJobsRetentionJob({ ...deps(purge), configError: 'QUEUE_X bad' })
        await expect(job.run(context(false))).rejects.toThrow(/Invalid queue configuration/)
        expect(purge).not.toHaveBeenCalled()
    })
})
