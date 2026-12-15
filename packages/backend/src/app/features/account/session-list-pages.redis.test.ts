import type { Redis } from 'ioredis'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import {
    cleanupTestRedis,
    createTestRedis,
    hasRedis,
} from '../../../test-support/redis-test-client.js'

// The session list of the account page on a real Redis, through the service: the cursor
// contract (feat-447). A page bounded by the scan limit may be empty and still have a cursor;
// the client goes on with it, and the current session comes on the first page only.

const { PREFIX } = vi.hoisted(() => {
    process.env['APP_KEY'] ??= 'k'.repeat(16) + '3f9a1c7e5b2d4f60'
    return { PREFIX: `test:${crypto.randomUUID()}:` }
})

const silent = vi.hoisted(() => {
    const value: Record<string, unknown> = {
        error: vi.fn(),
        warn: vi.fn(),
        info: vi.fn(),
        debug: vi.fn(),
    }
    value['child'] = () => value
    return value
})
vi.mock('#logger', () => ({ default: silent }))
vi.mock('#vendor/utils/logger.js', () => ({ default: silent }))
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

const { default: client, redisHealth } = (await import('#database/redis.js')) as unknown as {
    default: Redis
    redisHealth: { stop(): void }
}
const storage = await import('#vendor/utils/session/redis-session-storage.js')
const { sessionPublicId } = await import('#vendor/utils/session/session-public-id.js')
const { SESSION_PAGE_SCAN_LIMIT } = await import('#vendor/utils/session/session-index.js')
const { sessionListService } = await import('./session-list-service.js')

const admin = createTestRedis(PREFIX)
const TOKEN = 'pagesUserToken000001'
const BASE = Date.now() - 60 * 60_000

const sessionInfoOf = (id: string, createdAtMs: number) => {
    const publicId = sessionPublicId(id)
    return {
        id,
        data: {
            userId: '42',
            userToken: TOKEN,
            csrfToken: 'c'.repeat(43),
            device: {
                publicId,
                ip: '203.0.113.7',
                userAgent: 'Mozilla/5.0',
                method: 'password' as const,
                signedInAt: new Date(createdAtMs).toISOString(),
            },
        },
        createdAt: new Date(createdAtMs).toISOString(),
    }
}

const create = async (id: string, createdAtMs: number) => {
    const info = sessionInfoOf(id, createdAtMs)
    await storage.createSignedInSession(info, TOKEN, info.data.device.publicId, createdAtMs)
    return info
}

beforeAll(async () => {
    if (!hasRedis) return
    await admin.connect()
    await client.connect()
    await cleanupTestRedis(admin)
})
afterAll(async () => {
    if (!hasRedis) return
    await cleanupTestRedis(admin)
    redisHealth.stop()
    client.disconnect(false)
    await admin.quit()
})

describe.skipIf(!hasRedis)('session list pages through the service (feat-447)', () => {
    it('an empty first page with a cursor goes on; current on the first page only, never in items', async () => {
        // The current session is the newest; then a scan limit of dead members; then live ones.
        const current = await create('current', BASE + 1_000)
        const dead: string[] = []
        for (let i = 0; i < SESSION_PAGE_SCAN_LIMIT; i += 1) {
            const info = await create(`dead-${String(i).padStart(4, '0')}`, BASE - i)
            dead.push(info.id)
        }
        const live = [
            await create('live-1', BASE - 100_000),
            await create('live-2', BASE - 100_001),
        ]
        const pipeline = admin.pipeline()
        for (const id of dead) pipeline.del(`session:${TOKEN}:${id}`)
        await pipeline.exec()

        const list = async (cursor: string | undefined) => {
            const result = await sessionListService.list({ userId: '42', current, cursor })
            if (!result.isOk()) throw new Error('expected a page')
            return result.value
        }

        const first = await list(undefined)
        expect(first.current?.id).toBe(current.data.device.publicId)
        expect(first.items).toEqual([])
        expect(first.nextCursor).toEqual(expect.any(String))

        const second = await list(first.nextCursor ?? undefined)
        expect(second.current).toBeNull()
        expect(second.items.map((view) => view.id)).toEqual(
            live.map((info) => info.data.device.publicId),
        )
        expect(second.items.some((view) => view.id === current.data.device.publicId)).toBe(false)
        expect(second.nextCursor).toBeNull()
    })

    it('answers a cursor it did not make with 400 invalid_cursor', async () => {
        const current = await create('asking', BASE + 2_000)
        const old = Buffer.from(`${String(BASE)}:${current.data.device.publicId}`).toString(
            'base64url',
        )
        for (const cursor of [old, 'garbage', 'v1.!!!']) {
            const result = await sessionListService.list({ userId: '42', current, cursor })
            expect(result.isErr() && result.error).toMatchObject({
                _tag: 'BadRequest',
                reason: 'invalid_cursor',
            })
        }
    })
})
