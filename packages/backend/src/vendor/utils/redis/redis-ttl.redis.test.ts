import type { Redis } from 'ioredis'
import { ms, seconds, toSecondsCeil } from 'shared/brand'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import {
    cleanupTestRedis,
    createTestRedis,
    hasRedis,
} from '../../../test-support/redis-test-client.js'

// feat-270 (plan Р7, T39) on a real Redis: a key written through the typed TTL helpers lives
// exactly as long as its unit says, never less. The writers of the application that use them:
// app/services/auth/redis-writer-ttl.redis.test.ts.

const { PREFIX } = vi.hoisted(() => ({ PREFIX: `test:${crypto.randomUUID()}:` }))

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

const { default: client, redisHealth } = (await import('#database/redis.js')) as unknown as {
    default: Redis
    redisHealth: { stop(): void }
}
const {
    getAndRenewTtlSeconds,
    setIfAbsentWithTtlMs,
    setIfAbsentWithTtlSeconds,
    setWithTtlSeconds,
} = await import('#vendor/utils/redis/redis-ttl.js')

const admin = createTestRedis(PREFIX)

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

describe.skipIf(!hasRedis)('typed Redis TTL helpers', () => {
    it('setWithTtlSeconds writes an EX expiry in seconds', async () => {
        await setWithTtlSeconds(client, 'ttl:ex', 'v', seconds(120))
        const ttl = await admin.ttl('ttl:ex')
        expect(ttl).toBeGreaterThan(118)
        expect(ttl).toBeLessThanOrEqual(120)
    })

    it('a fractional duration rounded up by toSecondsCeil never ends early', async () => {
        await setWithTtlSeconds(client, 'ttl:ceil', 'v', toSecondsCeil(ms(1_500)))
        // 1.5 s becomes 2 s, not 1 s.
        expect(await admin.pttl('ttl:ceil')).toBeGreaterThan(1_500)
    })

    // The forms the session layer uses.
    it('setIfAbsentWithTtlSeconds writes an EX expiry, only once', async () => {
        expect(await setIfAbsentWithTtlSeconds(client, 'ttl:ex-nx', 'a', seconds(90))).toBe('OK')
        expect(await setIfAbsentWithTtlSeconds(client, 'ttl:ex-nx', 'b', seconds(90))).toBeNull()
        const ttl = await admin.ttl('ttl:ex-nx')
        expect(ttl).toBeGreaterThan(88)
        expect(ttl).toBeLessThanOrEqual(90)
    })

    it('getAndRenewTtlSeconds reads the value and renews the EX expiry', async () => {
        await setWithTtlSeconds(client, 'ttl:getex', 'v', seconds(5))
        expect(await getAndRenewTtlSeconds(client, 'ttl:getex', seconds(300))).toBe('v')
        expect(await admin.ttl('ttl:getex')).toBeGreaterThan(298)
        expect(await getAndRenewTtlSeconds(client, 'ttl:gone', seconds(300))).toBeNull()
    })

    it('setIfAbsentWithTtlMs writes a PX expiry in milliseconds, only once', async () => {
        expect(await setIfAbsentWithTtlMs(client, 'ttl:px', 'a', ms(5_000))).toBe('OK')
        expect(await setIfAbsentWithTtlMs(client, 'ttl:px', 'b', ms(5_000))).toBeNull()
        const pttl = await admin.pttl('ttl:px')
        expect(pttl).toBeGreaterThan(4_000)
        expect(pttl).toBeLessThanOrEqual(5_000)
        expect(await admin.get('ttl:px')).toBe('a')
    })
})
