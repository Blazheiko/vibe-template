import { createServer } from 'node:net'

import { eq } from 'drizzle-orm'
import type { Redis } from 'ioredis'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'

import { hasPg } from '../../../test-support/pg-test-db.js'
import { describeIf } from '../../../test-support/describe-if.js'
import { FACTORY_PASSWORD, createFactories } from '../../../test-support/factories/index.js'
import {
    cleanupTestRedis,
    createTestRedis,
    hasRedis,
} from '../../../test-support/redis-test-client.js'
import type { NotificationId, UserId } from '#app/shared/domain/ids.js'

// feat-236 T5: the notification center over HTTP — a real uWebSockets.js server with the
// real route table and the real session_web, csrf_guard and auth_guard, against a real PostgreSQL
// and Redis. The sign-in notices are replaced, so a test owns every notification it reads.

const getFreePort = () =>
    new Promise<number>((resolve, reject) => {
        const probe = createServer()
        probe.once('error', reject)
        probe.listen(0, '127.0.0.1', () => {
            const address = probe.address()
            probe.close(() => {
                resolve(typeof address === 'object' && address !== null ? address.port : 0)
            })
        })
    })

const PORT = await getFreePort()
const ORIGIN = `http://localhost:${String(PORT)}`

const { PREFIX } = vi.hoisted(() => {
    process.env['APP_KEY'] ??= 'k'.repeat(16) + '3f9a1c7e5b2d4f60'
    process.env['CSRF_ENFORCE'] = 'true'
    process.env['CSRF_STRICT_ORIGIN'] = 'true'
    process.env['SESSION_TOKEN_CHECK_TIMEOUT_MS'] = '400'
    return { PREFIX: `test:${crypto.randomUUID()}:` }
})
process.env['CSRF_ALLOWED_ORIGINS'] = ORIGIN

const silent = vi.hoisted(() => {
    const logger = {
        error: () => undefined,
        warn: () => undefined,
        info: () => undefined,
        debug: () => undefined,
        child: (): unknown => logger,
    }
    return logger
})
vi.mock('#logger', () => ({ default: silent }))
vi.mock('#vendor/utils/logger.js', () => ({ default: silent }))
vi.mock('#config/app.js', async (importOriginal) => {
    const actual = await importOriginal<{ default: Record<string, unknown> }>()
    return {
        default: {
            ...actual.default,
            host: '127.0.0.1',
            port: PORT,
            serveStatic: false,
            unixPath: undefined,
            pathPrefix: 'api',
        },
    }
})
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
vi.mock('#vendor/utils/rate-limit/http-rate-limit.js', () => ({
    default: () => true,
    checkGlobalRateLimit: () => true,
}))
vi.mock('#app/shared/auth/auth-throttle-service.js', () => ({
    consumeAuthThrottle: () => Promise.resolve({ allowed: true, count: 1 }),
    resetAuthThrottle: () => Promise.resolve(undefined),
}))
vi.mock('./user-notification-service.js', () => ({
    userNotificationService: { security: vi.fn(), supportReply: vi.fn() },
}))

describeIf(hasPg && hasRedis)('notification center over HTTP', async () => {
    const { db, pool } = await import('#database/db.js')
    const factories = createFactories(import.meta.url)
    const { sessionCheckPool } = await import('#database/session-check-db.js')
    const { users, notifications } = await import('#database/schema.js')
    const { default: redisClient, redisHealth } =
        (await import('#database/redis.js')) as unknown as {
            default: Redis
            redisHealth: { stop(): void }
        }
    const { default: sessionConfig } = await import('#config/session.js')

    // Registers the WebSocket hooks (needed by stopServer) and the sessionToken check.
    await import('#app/start/index.js')

    const admin = createTestRedis(PREFIX)
    const createdUserIds: UserId[] = []
    let stopServer: ((type?: string) => Promise<void>) | undefined

    const insertUser = async () => {
        const row = await factories.makeUser(db, { emailVerifiedAt: new Date() })
        createdUserIds.push(row.id)
        return row
    }

    interface Reply {
        status: number
        body: Record<string, unknown>
        setCookie: string | undefined
    }

    // One browser: a cookie and the CSRF token of its current session.
    class Browser {
        cookie: string | undefined
        csrf: string | undefined

        async request(
            method: 'GET' | 'POST' | 'PUT',
            path: string,
            options: { body?: unknown; csrf?: string | null } = {},
        ): Promise<Reply> {
            const headers: Record<string, string> = { origin: ORIGIN }
            if (this.cookie !== undefined)
                headers['cookie'] = `${sessionConfig.cookieName}=${this.cookie}`
            const csrf = options.csrf === undefined ? this.csrf : options.csrf
            if (csrf !== null && csrf !== undefined) headers['x-csrf-token'] = csrf
            if (options.body !== undefined) headers['content-type'] = 'application/json'
            const response = await fetch(`http://127.0.0.1:${String(PORT)}/api${path}`, {
                method,
                headers,
                ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
            })
            const text = await response.text()
            const body = (text === '' ? {} : JSON.parse(text)) as Record<string, unknown>
            const setCookie = response.headers
                .getSetCookie()
                .find((value) => value.startsWith(`${sessionConfig.cookieName}=`))
            return { status: response.status, body, setCookie }
        }

        keep(reply: Reply): Reply {
            if (reply.setCookie !== undefined) {
                this.cookie = reply.setCookie.slice(
                    sessionConfig.cookieName.length + 1,
                    reply.setCookie.indexOf(';'),
                )
            }
            if (typeof reply.body['csrfToken'] === 'string') this.csrf = reply.body['csrfToken']
            return reply
        }

        init(): Promise<Reply> {
            return this.request('GET', '/main/init').then((reply) => this.keep(reply))
        }

        async signIn(email: string): Promise<void> {
            await this.init()
            const reply = this.keep(
                await this.request('POST', '/auth/login', {
                    body: { identifier: email, password: FACTORY_PASSWORD },
                }),
            )
            expect(reply.status).toBe(200)
        }
    }

    const signedIn = async (email: string): Promise<Browser> => {
        const browser = new Browser()
        await browser.signIn(email)
        return browser
    }

    beforeAll(async () => {
        await admin.connect()
        await redisClient.connect()

        const { routesHandler } = await import('#vendor/start/router.js')
        const { default: httpRoutes } = await import('#app/http/http-routes.js')
        const server = await import('#vendor/start/server.js')
        stopServer = server.stopServer
        await server.initServer({
            middlewares: (await import('#app/http/kernel.js')).appMiddlewares,
            httpRoutes: routesHandler(httpRoutes),
            wsRoutesByUrl: new Map(),
            sourceHttpRoutes: httpRoutes,
            sourceWsRoutes: [],
        } as never)
    })

    afterAll(async () => {
        await stopServer?.('test')
        for (const id of createdUserIds) await db.delete(users).where(eq(users.id, id))
        await cleanupTestRedis(admin)
        redisHealth.stop()
        redisClient.disconnect(false)
        await admin.quit()
        await sessionCheckPool.end()
        await pool.end()
    })

    const add = async (
        userId: UserId,
        link: string | null = '/account',
    ): Promise<NotificationId> => {
        const [row] = await db
            .insert(notifications)
            .values({ userId, category: 'security', kind: 'security.logout_all', params: {}, link })
            .returning({ id: notifications.id })
        if (row === undefined) throw new Error('notification not inserted')
        return row.id
    }
    const readAtOf = async (id: NotificationId) =>
        (
            await db
                .select({ readAt: notifications.readAt })
                .from(notifications)
                .where(eq(notifications.id, id))
        ).at(0)?.readAt

    const OUT_OF_RANGE = '9223372036854775808'

    it('anonymous: 401 for every route', async () => {
        const visitor = new Browser()
        await visitor.init()
        for (const [method, path, body] of [
            ['GET', '/notifications', undefined],
            ['GET', '/notifications/unread-count', undefined],
            ['POST', '/notifications/1/read', {}],
            ['POST', '/notifications/read-all', { upTo: '1' }],
            ['GET', '/notifications/preferences', undefined],
            [
                'PUT',
                '/notifications/preferences',
                { category: 'support', channel: 'push', enabled: false },
            ],
        ] as const) {
            expect((await visitor.request(method, path, { body })).status, path).toBe(401)
        }
    })

    it('pages newest first with a cursor; 20 by default; the unread filter', async () => {
        const user = await insertUser()
        const browser = await signedIn(user.email ?? '')
        const ids: NotificationId[] = []
        for (let i = 0; i < 25; i++) ids.push(await add(user.id))

        const first = await browser.request('GET', '/notifications')
        expect(first.status).toBe(200)
        const items = first.body['items'] as { id: string; kind: string; readAt: null }[]
        expect(items).toHaveLength(20)
        expect(items[0]).toMatchObject({
            id: String(ids[24]),
            kind: 'security.logout_all',
            category: 'security',
            params: {},
            link: '/account',
            readAt: null,
        })
        expect(first.body['unreadCount']).toBe(25)
        expect(first.body).not.toHaveProperty('next')
        const cursor = first.body['nextCursor']
        expect(cursor).toEqual(expect.any(String))

        const second = await browser.request(
            'GET',
            `/notifications?cursor=${String(cursor)}&limit=10`,
        )
        const secondItems = second.body['items'] as { id: string }[]
        expect(secondItems.map((item) => item.id)).toEqual(ids.slice(0, 5).reverse().map(String))
        expect(second.body['nextCursor']).toBeNull()
        expect(second.body['unreadCount']).toBe(25)

        await browser.request('POST', `/notifications/${String(ids[24])}/read`, { body: {} })
        const unread = await browser.request('GET', '/notifications?unread=1&limit=50')
        expect((unread.body['items'] as unknown[]).length).toBe(24)
    })

    it('read: another user, a missing id, a malformed id and one past bigint are one 404', async () => {
        const owner = await insertUser()
        const other = await insertUser()
        const id = await add(owner.id)
        const browser = await signedIn(other.email ?? '')

        for (const target of [String(id), '9000000000000', 'abc', '0', OUT_OF_RANGE]) {
            const reply = await browser.request('POST', `/notifications/${target}/read`, {
                body: {},
            })
            expect(reply.status, target).toBe(404)
            expect(reply.body['code'], target).toBe('not_found')
        }
        // The answer and the row: the owner's notification is still unread.
        expect(await readAtOf(id)).toBeNull()
    })

    it('read is idempotent: the same link again, read_at unchanged; a null link', async () => {
        const user = await insertUser()
        const browser = await signedIn(user.email ?? '')
        const id = await add(user.id, '/account#sessions')
        const plain = await add(user.id, null)

        const first = await browser.request('POST', `/notifications/${String(id)}/read`, {
            body: {},
        })
        expect(first.status).toBe(200)
        expect(first.body).toEqual({
            status: 'success',
            link: '/account#sessions',
            unreadCount: 1,
        })
        const readAt = await readAtOf(id)
        const again = await browser.request('POST', `/notifications/${String(id)}/read`, {
            body: {},
        })
        expect(again.body).toEqual(first.body)
        expect(await readAtOf(id)).toEqual(readAt)

        const none = await browser.request('POST', `/notifications/${String(plain)}/read`, {
            body: {},
        })
        expect(none.body).toEqual({ status: 'success', link: null, unreadCount: 0 })
    })

    it('read-all marks every id <= upTo and none above', async () => {
        const user = await insertUser()
        const browser = await signedIn(user.email ?? '')
        const ids: NotificationId[] = []
        for (let i = 0; i < 4; i++) ids.push(await add(user.id))

        const reply = await browser.request('POST', '/notifications/read-all', {
            body: { upTo: String(ids[2]) },
        })
        expect(reply.body).toEqual({ status: 'success', unreadCount: 1 })
        expect(await readAtOf(ids[3]!)).toBeNull()
        expect(await readAtOf(ids[0]!)).toBeInstanceOf(Date)
    })

    it('bounds: a cursor or upTo past bigint, a limit outside 1-50 are refused before SQL', async () => {
        const user = await insertUser()
        const browser = await signedIn(user.email ?? '')

        // The schema refuses an id past bigint (and 0, a leading zero) with 422.
        for (const value of [OUT_OF_RANGE, '0', '007']) {
            const upTo = await browser.request('POST', '/notifications/read-all', {
                body: { upTo: value },
            })
            expect(upTo.status, value).toBe(422)
        }
        for (const limit of ['0', '51', 'x']) {
            expect((await browser.request('GET', `/notifications?limit=${limit}`)).status).toBe(422)
        }
    })

    it('cursor: the old ?before and an over-long cursor are 422, a foreign one 400 invalid_cursor', async () => {
        const user = await insertUser()
        const browser = await signedIn(user.email ?? '')

        for (const query of ['before=123', `cursor=${'x'.repeat(513)}`]) {
            const reply = await browser.request('GET', `/notifications?${query}`)
            expect(reply.status, query).toBe(422)
            expect(reply.body['code'], query).toBe('validation_failed')
        }
        const past = Buffer.from(`["notifications","${OUT_OF_RANGE}"]`).toString('base64url')
        // A support history cursor holds a row id too: it is not a cursor of this list.
        const foreign = Buffer.from('["support-history","5"]').toString('base64url')
        for (const cursor of ['123', '!!!', `v2.${past}`, `v1.${past}`, `v1.${foreign}`]) {
            const reply = await browser.request(
                'GET',
                `/notifications?cursor=${encodeURIComponent(cursor)}`,
            )
            expect(reply.status, cursor).toBe(400)
            expect(reply.body, cursor).toMatchObject({
                code: 'bad_request',
                reason: 'invalid_cursor',
            })
        }
    })

    it('preferences: defaults, a change, locked and absent channels refused', async () => {
        const user = await insertUser()
        const browser = await signedIn(user.email ?? '')

        const initial = await browser.request('GET', '/notifications/preferences')
        expect(initial.body['preferences']).toEqual([
            { category: 'security', channel: 'push', enabled: true, locked: false },
            { category: 'security', channel: 'email', enabled: true, locked: true },
            { category: 'support', channel: 'push', enabled: true, locked: false },
        ])

        const changed = await browser.request('PUT', '/notifications/preferences', {
            body: { category: 'support', channel: 'push', enabled: false },
        })
        expect(changed.status).toBe(200)
        expect(changed.body['preferences']).toContainEqual({
            category: 'support',
            channel: 'push',
            enabled: false,
            locked: false,
        })

        const locked = await browser.request('PUT', '/notifications/preferences', {
            body: { category: 'security', channel: 'email', enabled: false },
        })
        expect(locked.status).toBe(400)
        expect(locked.body['reason']).toBe('channel_locked')
        const absent = await browser.request('PUT', '/notifications/preferences', {
            body: { category: 'support', channel: 'email', enabled: true },
        })
        expect(absent.status).toBe(400)
        expect(absent.body['reason']).toBe('channel_unavailable')
    })

    it('a mutation without the CSRF token is refused and changes nothing', async () => {
        const user = await insertUser()
        const browser = await signedIn(user.email ?? '')
        const id = await add(user.id)

        const reply = await browser.request('POST', `/notifications/${String(id)}/read`, {
            body: {},
            csrf: null,
        })
        expect(reply.status).toBe(403)
        expect(await readAtOf(id)).toBeNull()
    })
})
