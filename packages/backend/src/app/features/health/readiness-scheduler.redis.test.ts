import type { Redis } from 'ioredis'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import {
    cleanupTestRedis,
    createTestRedis,
    hasRedis,
} from '../../../test-support/redis-test-client.js'
import type { Job, JobContext, Outcome } from '#vendor/scheduler/job.js'
import type { SchedulerState } from '#vendor/scheduler/scheduler-state.js'

// feat-222 (scheduler plan, step 6): readiness does not depend on the scheduler, on a real Redis:
// the real withJobLease and the real state store; only the slot clock and the logger are fakes.
// The scheduler engine itself: vendor/scheduler/scheduler.redis.test.ts.

const { PREFIX } = vi.hoisted(() => ({ PREFIX: `test:${crypto.randomUUID()}:` }))

vi.mock('#config/redis.js', async (importActual) => {
    const actual = await importActual<{ default: object }>()
    return { default: { ...actual.default, keyPrefix: PREFIX } }
})
vi.mock('#database/redis.js', async () => {
    const { Redis: Client } = await import('ioredis')
    const { mainRedisOptions } = await import('#database/redis-main-options.js')
    const { createRedisHealth, createWithRedis } = await import('#database/redis-health.js')
    const { host: _host, port: _port, ...contract } = mainRedisOptions
    const client = new Client(process.env['REDIS_TEST_URL'] ?? 'redis://127.0.0.1:6379', {
        ...contract,
        keyPrefix: PREFIX,
        lazyConnect: true,
    })
    const redisHealth = createRedisHealth(client, {
        logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
    })
    return { default: client, redisHealth, withRedis: createWithRedis(client, redisHealth) }
})
vi.mock('#logger', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
// Readiness pings the database too; this suite has none. Only the Redis half and the
// independence from the scheduler are under test.
vi.mock('#app/features/health/health-repository.js', () => ({
    healthRepository: { pingDatabase: () => Promise.resolve() },
}))

const { default: client, redisHealth } = (await import('#database/redis.js')) as unknown as {
    default: Redis
    redisHealth: { stop(): void }
}
const { defineJob } = await import('#vendor/scheduler/job.js')
const { jobLeaseKey } = await import('#vendor/scheduler/job-lease.js')
const { createScheduler } = await import('#vendor/scheduler/scheduler.js')
const { redisSchedulerState } = await import('#vendor/scheduler/scheduler-state.js')
const { readinessService } = await import('#app/features/health/readiness-service.js')

const admin = createTestRedis(PREFIX)
const MINUTE = 60_000
const T0 = Date.parse('2026-11-18T03:05:00Z')

let n = 0
const freshName = (): string => {
    n += 1
    return `sched-redis-${String(n)}`
}

function replica(jobs: Job[], state: SchedulerState = redisSchedulerState) {
    let now = T0
    const entries: { outcome?: Outcome }[] = []
    const record = vi.fn((entry: object) => {
        entries.push(entry)
    })
    const logger = { info: record, warn: record, error: record }
    const scheduler = createScheduler({
        jobs,
        clock: { now: () => now },
        state,
        logger,
        reporter: { captureException: vi.fn() },
        stopDrainMs: 100,
    })
    return {
        scheduler,
        logger,
        outcomes: (): Outcome[] =>
            entries.map((entry) => entry.outcome).filter((o): o is Outcome => o !== undefined),
        advance: (ms: number): void => {
            now += ms
        },
    }
}

const every1m = (
    name: string,
    run: (ctx: JobContext) => Promise<{ matched: number; changed: number }>,
) => defineJob({ name, schedule: { every: '1m' }, timeout: '1m', run })

beforeAll(async () => {
    if (!hasRedis) return
    await admin.connect()
    await client.connect()
})
afterAll(async () => {
    if (!hasRedis) return
    await cleanupTestRedis(admin)
    redisHealth.stop()
    client.disconnect(false)
    await admin.quit()
})

describe.skipIf(!hasRedis)('readiness next to the scheduler on Redis', () => {
    it('readiness does not depend on the scheduler: ready after a failed job and a busy lease', async () => {
        const name = freshName()
        const a = replica([every1m(name, () => Promise.reject(new Error('boom')))])
        await a.scheduler.tick()
        await admin.set(jobLeaseKey(name), 'someone-else', 'PX', 5_000)
        a.advance(10 * MINUTE)
        await a.scheduler.tick()

        expect(a.outcomes()).toEqual(['failed', 'skipped-locked'])
        expect(await readinessService.check()).toEqual({ ready: true })
    })
})
