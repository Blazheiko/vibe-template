import { createServer } from 'node:net'
import { uid } from '../../../test-support/ids.js'

import { eq } from 'drizzle-orm'
import type { Redis } from 'ioredis'
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest'

import { hasPg } from '../../../test-support/pg-test-db.js'
import { describeIf } from '../../../test-support/describe-if.js'
import { enrollTestTotp, type TestTotp } from '../../../test-support/test-totp.js'
import { FACTORY_PASSWORD, createFactories } from '../../../test-support/factories/index.js'
import {
    cleanupTestRedis,
    createTestRedis,
    hasRedis,
} from '../../../test-support/redis-test-client.js'
import { isStaffRole, type Role } from 'shared/access'
import type { UserId } from '#app/shared/domain/ids.js'

// feat-235 T6 and T6a: GET /admin/audit-events over HTTP with the real route table, session_web,
// csrf_guard, auth_guard and admin_guard, against a real PostgreSQL and Redis: who may read the
// log, every filter, the cursor over events with one occurred_at, and the history of one object
// in the order its changes were applied (two edits of a prompt and of an article that raced for
// the row lock). Only per-IP limits, the auth throttle, notifications and indexing are replaced.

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
vi.mock('#app/features/notifications/user-notification-service.js', () => ({
    userNotificationService: { security: vi.fn(), supportReply: vi.fn() },
}))
vi.mock('#app/features/support/support-embedding-service.js', () => ({
    supportEmbeddingService: {
        indexArticle: () => Promise.resolve(true),
        reindexAll: () => Promise.resolve({ indexed: 0, failed: [] }),
    },
}))

const PASSWORD = FACTORY_PASSWORD

describeIf(hasPg && hasRedis)('PATCH /admin/users/:id/role (feat-241)', async () => {
    const { db, pool } = await import('#database/db.js')
    const factories = createFactories(import.meta.url)
    const { sessionCheckPool } = await import('#database/session-check-db.js')
    const { auditEvents, users } = await import('#database/schema.js')
    const { default: redisClient, redisHealth } =
        (await import('#database/redis.js')) as unknown as {
            default: Redis
            redisHealth: { stop(): void }
        }
    const { default: sessionConfig } = await import('#config/session.js')

    await import('#app/start/index.js')

    const redisAdmin = createTestRedis(PREFIX)
    const createdUserIds: UserId[] = []
    let stopServer: ((type?: string) => Promise<void>) | undefined

    const insertUser = async (role: Role, name = 'role-http', verified = true) => {
        const row = await factories.makeUser(db, {
            name,
            emailVerifiedAt: verified ? new Date() : null,
            role,
        })
        createdUserIds.push(row.id)
        return row
    }

    interface Reply {
        status: number
        body: Record<string, unknown>
    }

    class Browser {
        cookie: string | undefined
        csrf: string | undefined
        /** Other cookies, such as the second-step ticket of a sign-in with MFA. */
        others = new Map<string, string>()

        async request(
            method: 'GET' | 'POST' | 'PATCH',
            path: string,
            body?: unknown,
        ): Promise<Reply> {
            const headers: Record<string, string> = { origin: ORIGIN }
            const cookies = [...this.others].map(([name, value]) => `${name}=${value}`)
            if (this.cookie !== undefined)
                cookies.push(`${sessionConfig.cookieName}=${this.cookie}`)
            if (cookies.length > 0) headers['cookie'] = cookies.join('; ')
            if (this.csrf !== undefined) headers['x-csrf-token'] = this.csrf
            if (body !== undefined) headers['content-type'] = 'application/json'
            const response = await fetch(`http://127.0.0.1:${String(PORT)}/api${path}`, {
                method,
                headers,
                ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
            })
            const text = await response.text()
            const parsed = (text === '' ? {} : JSON.parse(text)) as Record<string, unknown>
            for (const line of response.headers.getSetCookie()) {
                const [pair = ''] = line.split(';')
                const name = pair.slice(0, pair.indexOf('='))
                if (name === sessionConfig.cookieName) continue
                const value = pair.slice(pair.indexOf('=') + 1)
                if (value === '') this.others.delete(name)
                else this.others.set(name, value)
            }
            const setCookie = response.headers
                .getSetCookie()
                .find((value) => value.startsWith(`${sessionConfig.cookieName}=`))
            if (setCookie !== undefined) {
                this.cookie = setCookie.slice(
                    sessionConfig.cookieName.length + 1,
                    setCookie.indexOf(';'),
                )
            }
            if (typeof parsed['csrfToken'] === 'string') this.csrf = parsed['csrfToken']
            return { status: response.status, body: parsed }
        }

        /** Signs in; with `totp`, answers the second step (a staff account has MFA, feat-247). */
        async signIn(email: string, totp?: TestTotp): Promise<void> {
            await this.request('GET', '/main/init')
            const reply = await this.request('POST', '/auth/login', {
                identifier: email,
                password: PASSWORD,
            })
            expect(reply.status).toBe(200)
            if (reply.body['status'] !== 'mfa_required') return
            if (totp === undefined) throw new Error('the account asks for a second factor')
            const verified = await this.request('POST', '/auth/mfa/verify', {
                method: 'totp',
                code: totp.code(),
            })
            expect(verified.status).toBe(200)
        }

        setRole(id: UserId | string, body: unknown): Promise<Reply> {
            return this.request('PATCH', `/admin/users/${String(id)}/role`, body)
        }

        users(query: string): Promise<Reply> {
            return this.request('GET', `/admin/users?${query}`)
        }
    }

    const signedIn = async (role: Role, name?: string) => {
        const user = await insertUser(role, name)
        // A staff role uses its permissions with a second factor (on by default).
        const totp = isStaffRole(role) ? await enrollTestTotp(user.id) : undefined
        const browser = new Browser()
        await browser.signIn(user.email ?? '', totp)
        return { user, browser }
    }

    beforeAll(async () => {
        await redisAdmin.connect()
        await redisClient.connect()
        const { routesHandler, createWsRoutesByUrl } = await import('#vendor/start/router.js')
        const { default: httpRoutes } = await import('#app/http/http-routes.js')
        const { default: wsRoutes } = await import('#app/http/ws-routes.js')
        const server = await import('#vendor/start/server.js')
        stopServer = server.stopServer
        await server.initServer({
            middlewares: (await import('#app/http/kernel.js')).appMiddlewares,
            httpRoutes: routesHandler(httpRoutes),
            wsRoutesByUrl: createWsRoutesByUrl(routesHandler(wsRoutes)),
            sourceHttpRoutes: httpRoutes,
            sourceWsRoutes: wsRoutes,
        })
    })

    afterEach(() => {
        vi.restoreAllMocks()
    })

    afterAll(async () => {
        await stopServer?.('test')
        for (const id of createdUserIds) {
            await db.delete(auditEvents).where(eq(auditEvents.targetUserId, id))
            await db.delete(auditEvents).where(eq(auditEvents.actorUserId, id))
            await db.delete(users).where(eq(users.id, id))
        }
        await cleanupTestRedis(redisAdmin)
        redisHealth.stop()
        redisClient.disconnect(false)
        await redisAdmin.quit()
        await sessionCheckPool.end()
        await pool.end()
    })

    const roleOf = async (id: UserId): Promise<Role | undefined> => {
        const [row] = await db.select({ role: users.role }).from(users).where(eq(users.id, id))
        return row?.role
    }

    it('answers 401 without a session and 403 without users.roles.assign', async () => {
        const target = await insertUser('user')
        const anonymous = new Browser()
        await anonymous.request('GET', '/main/init')
        expect((await anonymous.setRole(target.id, { role: 'kb_editor' })).status).toBe(401)

        for (const role of ['user', 'support_operator', 'kb_editor'] as const) {
            const { browser } = await signedIn(role)
            const reply = await browser.setRole(target.id, { role: 'kb_editor' })
            expect(reply.status, role).toBe(403)
            expect(reply.body).toMatchObject({ status: 'error', code: 'forbidden' })
        }
        expect(await roleOf(target.id)).toBe('user')
    })

    it('lets an admin give a role, with an audit event of the request, and lists it', async () => {
        const { user: admin, browser } = await signedIn('admin')
        const target = await insertUser('user', 'future editor')
        await enrollTestTotp(target.id)

        const reply = await browser.setRole(target.id, { role: 'kb_editor' })

        expect(reply.status).toBe(200)
        expect(reply.body).toEqual({
            status: 'success',
            user: { id: String(target.id), role: 'kb_editor' },
            changed: true,
        })
        const [event] = await db
            .select()
            .from(auditEvents)
            .where(eq(auditEvents.targetUserId, target.id))
        expect(event).toMatchObject({
            action: 'user.role.changed',
            actorKind: 'user',
            actorUserId: admin.id,
            actorRole: 'admin',
            changes: { role: { from: 'user', to: 'kb_editor' } },
        })
        expect(event?.requestId).toMatch(/^[0-9a-f-]{36}$/)

        const again = await browser.setRole(target.id, { role: 'kb_editor' })
        expect(again.body).toMatchObject({ status: 'success', changed: false })

        const listed = await browser.users(`userId=${String(target.id)}`)
        expect(listed.body['items']).toEqual([
            expect.objectContaining({
                id: String(target.id),
                role: 'kb_editor',
                emailVerified: true,
            }),
        ])
        const filtered = await browser.users('role=kb_editor&limit=100')
        const roles = (filtered.body['items'] as { role: string }[]).map((item) => item.role)
        expect(roles.length).toBeGreaterThan(0)
        expect(new Set(roles)).toEqual(new Set(['kb_editor']))
    })

    it('holds a user_admin to its delegation policy and refuses its own role', async () => {
        const { user: userAdmin, browser } = await signedIn('user_admin')
        const target = await insertUser('user')
        await enrollTestTotp(target.id)
        const admin = await insertUser('admin')

        expect((await browser.setRole(target.id, { role: 'support_operator' })).status).toBe(200)
        for (const [id, role] of [
            [target.id, 'admin'],
            [target.id, 'user_admin'],
            [admin.id, 'user'],
            [userAdmin.id, 'user'],
        ] as const) {
            const reply = await browser.setRole(id, { role })
            expect(reply.status, `${String(id)} ${role}`).toBe(403)
        }
        expect(await roleOf(admin.id)).toBe('admin')
        expect(await roleOf(userAdmin.id)).toBe('user_admin')
    })

    it('answers 409 identity_unverified, 404, 400 and 422 with the canonical bodies', async () => {
        const { browser } = await signedIn('admin')
        const unverified = await insertUser('user', 'unverified', false)

        const refused = await browser.setRole(unverified.id, { role: 'support_operator' })
        expect(refused.status).toBe(409)
        expect(refused.body).toMatchObject({
            status: 'error',
            code: 'conflict',
            reason: 'identity_unverified',
        })

        expect((await browser.setRole(uid(9_000_000_000_000), { role: 'user' })).status).toBe(404)
        expect((await browser.setRole('abc', { role: 'user' })).status).toBe(400)
        expect((await browser.setRole(unverified.id, { role: 'root' })).status).toBe(422)
        expect((await browser.setRole(unverified.id, { role: 'user', extra: 1 })).status).toBe(422)
    })

    // A staff role is given only to an account with a second factor.
    it('answers 409 mfa_not_enrolled for a staff role to an account without MFA', async () => {
        const { browser } = await signedIn('admin')
        const target = await insertUser('user', 'no factor')

        const refused = await browser.setRole(target.id, { role: 'support_operator' })
        expect(refused.status).toBe(409)
        expect(refused.body).toMatchObject({
            status: 'error',
            code: 'conflict',
            reason: 'mfa_not_enrolled',
        })
        expect(await roleOf(target.id)).toBe('user')

        await enrollTestTotp(target.id)
        expect((await browser.setRole(target.id, { role: 'support_operator' })).status).toBe(200)
        expect(await roleOf(target.id)).toBe('support_operator')
    })

    it('refuses an actor lowered since its session began (the guard reads the role per request)', async () => {
        const { user: userAdmin, browser } = await signedIn('user_admin')
        const target = await insertUser('user')
        await db.update(users).set({ role: 'user' }).where(eq(users.id, userAdmin.id))

        const reply = await browser.setRole(target.id, { role: 'kb_editor' })

        expect(reply.status).toBe(403)
        expect(await roleOf(target.id)).toBe('user')
    })

    // Review of feat-247, item 5: the reset rotates the token and deletes the session records
    // stored under the previous one (session:<token>:*, the index and the meta of the list).
    it('POST /admin/users/:id/mfa/reset deletes the sessions of the previous token from Redis', async () => {
        const { browser: adminBrowser } = await signedIn('admin')
        const target = await insertUser('user', 'reset target')
        const totp = await enrollTestTotp(target.id)
        const targetBrowser = new Browser()
        await targetBrowser.signIn(target.email ?? '', totp)
        const previous = target.sessionToken
        const keysOf = async (token: string): Promise<string[]> => {
            const found: string[] = []
            for (const pattern of [
                `${PREFIX}session:${token}:*`,
                `${PREFIX}session_index:${token}`,
                `${PREFIX}session_meta:${token}`,
            ]) {
                let cursor = '0'
                do {
                    const [next, keys] = await redisAdmin.scan(cursor, 'MATCH', pattern)
                    cursor = next
                    found.push(...keys)
                } while (cursor !== '0')
            }
            return found
        }
        expect((await keysOf(previous)).length).toBeGreaterThan(0)

        const reply = await adminBrowser.request(
            'POST',
            `/admin/users/${String(target.id)}/mfa/reset`,
            {
                reason: 'lost the phone and the codes',
            },
        )

        expect(reply.status).toBe(200)
        expect(await keysOf(previous)).toEqual([])
        const [row] = await db.select().from(users).where(eq(users.id, target.id))
        expect(row?.sessionToken).not.toBe(previous)
    })

    // feat-447: the admin lists page by an opaque cursor; the total is on every page.
    it('pages the admin user list and the connection history by cursor; refuses a foreign one', async () => {
        const { browser } = await signedIn('admin')

        const first = await browser.users('limit=1')
        expect(first.status).toBe(200)
        expect(first.body).not.toHaveProperty('hasMore')
        const cursor = first.body['nextCursor']
        expect(cursor).toEqual(expect.any(String))
        const second = await browser.users(`limit=1&cursor=${String(cursor)}`)
        expect(second.status).toBe(200)
        expect(second.body['total']).toBe(first.body['total'])
        const ids = [first, second].map((reply) => (reply.body['items'] as { id: string }[])[0]?.id)
        expect(BigInt(ids[1] ?? '0')).toBeLessThan(BigInt(ids[0] ?? '0'))

        const history = await browser.request('GET', '/admin/history-online?limit=1')
        expect(history.status).toBe(200)
        expect(history.body).toMatchObject({ status: 'success', total: expect.any(Number) })
        expect(history.body).not.toHaveProperty('hasMore')
        expect(history.body).not.toHaveProperty('limit')

        for (const path of ['/admin/users', '/admin/history-online']) {
            // A bare id: the cursor of the format before the keyset cursor.
            for (const bad of ['42', '!!!', `v2.${Buffer.from('["1"]').toString('base64url')}`]) {
                const reply = await browser.request(
                    'GET',
                    `${path}?cursor=${encodeURIComponent(bad)}`,
                )
                expect(reply.status, `${path} ${bad}`).toBe(400)
                expect(reply.body).toMatchObject({ code: 'bad_request', reason: 'invalid_cursor' })
            }
            const long = await browser.request('GET', `${path}?cursor=${'x'.repeat(513)}`)
            expect(long.status, path).toBe(422)
            expect(long.body['code']).toBe('validation_failed')
        }

        // A cursor of one list is not a cursor of another, though both are keyed by an id.
        const foreign = await browser.request(
            'GET',
            `/admin/history-online?cursor=${String(cursor)}`,
        )
        expect(foreign.status).toBe(400)
        expect(foreign.body).toMatchObject({ code: 'bad_request', reason: 'invalid_cursor' })

        // An id inside the cursor that is not a row id: past bigint, zero, a leading zero.
        for (const id of ['9223372036854775808', '0', '007']) {
            const text = `v1.${Buffer.from(JSON.stringify(['online-history', id])).toString('base64url')}`
            const reply = await browser.request('GET', `/admin/history-online?cursor=${text}`)
            expect(reply.status, id).toBe(400)
            expect(reply.body).toMatchObject({ code: 'bad_request', reason: 'invalid_cursor' })
        }
        const valid = `v1.${Buffer.from('["online-history","9223372036854775807"]').toString('base64url')}`
        expect((await browser.request('GET', `/admin/history-online?cursor=${valid}`)).status).toBe(
            200,
        )
    })
})
