import { describe, expect, it } from 'vitest'

import { DATABASE_WRITE_BOUND_MS } from '#vendor/utils/redis/redis-lease.js'
import { moduleInstalled } from '../../../test-support/modules.js'

import { defineJob } from '#vendor/scheduler/job.js'
import { leaseForJob } from '#vendor/scheduler/job-lease.js'
import { jobs, resolveDisabledJobs } from './index.js'

const sample = defineJob({
    name: 'sample-job',
    schedule: { every: '1h' },
    timeout: '1m',
    run: () => Promise.resolve({ matched: 0, changed: 0 }),
})

describe('job registry', () => {
    it('has unique names', () => {
        const names = jobs.map((job) => job.name)
        expect(new Set(names).size).toBe(names.length)
    })

    it('contains the auth token cleanup (feat-223), the prompt retention (feat-224) and the audit retention (feat-235) and the notification retention (feat-236) and the queue retention (feat-448)', () => {
        expect(jobs.map((job) => job.name)).toEqual([
            'auth-token-cleanup',
            // Registered by the ai module in the jobs slot.
            ...(moduleInstalled('ai') ? ['llm-prompt-retention'] : []),
            'audit-events-retention',
            'notifications-retention',
            'queue-jobs-retention',
        ])
    })

    // A job that runs into its timeout must end with `timeout`, not with a lost lease.
    it.each(jobs.map((job) => [job.name, job] as const))(
        'gives %s a lease that outlives its timeout and the longest write',
        (_name, job) => {
            expect(leaseForJob(job.timeoutMs).maxLifetimeMs).toBeGreaterThan(
                job.timeoutMs + DATABASE_WRITE_BOUND_MS,
            )
        },
    )

    it('accepts disabled names of registered jobs', () => {
        expect(resolveDisabledJobs(['sample-job'], [sample])).toEqual(['sample-job'])
        expect(resolveDisabledJobs([], [])).toEqual([])
    })

    it('stops the startup on an unknown disabled name', () => {
        expect(() => resolveDisabledJobs(['sample-jbo'], [sample])).toThrow(
            'SCHEDULER_DISABLED_JOBS names unknown job(s) "sample-jbo"',
        )
    })
})
