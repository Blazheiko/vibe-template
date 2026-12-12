import { createServer } from 'node:net'
import type { NormalizedEmail } from '#app/shared/domain/email.js'
import type { TokenHash } from '#app/shared/domain/secrets.js'

import { createHash } from 'node:crypto'
import { eq } from 'drizzle-orm'
import type { Redis } from 'ioredis'
import pg from 'pg'
import type * as SessionStorage from '#vendor/utils/session/redis-session-storage.js'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { hasPg } from '../../../test-support/pg-test-db.js'
import { describeIf } from '../../../test-support/describe-if.js'
import { importModuleFile, itWithModule } from '../../../test-support/modules.js'
import {
    cleanupTestRedis,
    createTestRedis,
    hasRedis,
} from '../../../test-support/redis-test-client.js'
import type { UserId } from '#app/shared/domain/ids.js'

// ADR 0002 over HTTP: a real uWebSockets.js server with the real route table and the
// real session_web, csrf_guard and auth_guard, against a real PostgreSQL and Redis.
// Only what is not under test is replaced: per-IP rate limits, throttling and
// notifications. The cleanup of the Redis records (destroyAllSessions) can be made to
// fail, the way an unreachable Redis makes it fail.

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
const security = vi.hoisted(() => vi.fn())
vi.mock('#app/features/notifications/user-notification-service.js', () => ({
    userNotificationService: { security, supportReply: vi.fn() },
}))

const cleanup = vi.hoisted(() => ({ fail: false }))
vi.mock('#vendor/utils/session/redis-session-storage.js', async (importActual) => {
    const actual = await importActual<typeof SessionStorage>()
    return {
        ...actual,
        // What the real one answers when Redis is unreachable: nothing deleted, not complete.
        destroyAllSessions: (...args: Parameters<typeof actual.destroyAllSessions>) => {
            if (cleanup.fail) return Promise.resolve({ deleted: 0, complete: false })
            return actual.destroyAllSessions(...args)
        },
    }
})

describeIf(hasPg && hasRedis)('session revocation over HTTP', async () => {
    const { db, pool } = await import('#database/db.js')
    const { sessionCheckPool } = await import('#database/session-check-db.js')
    const { users, passwordResetTokens } = await import('#database/schema.js')
    const { default: redisClient, redisHealth } =
        (await import('#database/redis.js')) as unknown as {
            default: Redis
            redisHealth: { stop(): void }
        }
    const { hashPassword, validatePassword } = await import('metautil')
    const { userRepository } = await import('#app/shared/user/user-repository.js')
    const { passwordResetRepository } =
        await import('#app/shared/auth/password-reset-repository.js')
    const { getSession } = await import('#vendor/utils/session/redis-session-storage.js')
    const { default: sessionConfig } = await import('#config/session.js')
    const { default: databaseConfig } = await import('#config/database.js')

    // Registers the WebSocket hooks (needed by stopServer) and the sessionToken check.
    await import('#app/start/index.js')

    const admin = createTestRedis(PREFIX)
    const now = Date.now()
    const OLD_PASSWORD = 'old-secret-123'
    const createdUserIds: UserId[] = []
    let stopServer: ((type?: string) => Promise<void>) | undefined

    const insertUser = async (name: string) => {
        const [row] = await db
            .insert(users)
            .values({
                name,
                email: `${name}-${String(now)}@example.test` as NormalizedEmail,
                password: await hashPassword(OLD_PASSWORD),
                emailVerifiedAt: new Date(),
            })
            .returning()
        if (row === undefined) throw new Error('user not inserted')
        createdUserIds.push(row.id)
        return row
    }

    interface Reply {
        status: number
        body: Record<string, unknown>
        headers: Headers
        setCookie: string | undefined
    }

    // One browser: a cookie and the CSRF token of its current session.
    class Browser {
        cookie: string | undefined
        csrf: string | undefined

        async request(
            method: 'GET' | 'POST',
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
                // An OAuth start answers 302: the reply itself is what a test reads.
                redirect: 'manual',
                ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
            })
            const text = await response.text()
            const body = (text === '' ? {} : JSON.parse(text)) as Record<string, unknown>
            const setCookie = response.headers
                .getSetCookie()
                .find((value) => value.startsWith(`${sessionConfig.cookieName}=`))
            return { status: response.status, body, headers: response.headers, setCookie }
        }

        /** Applies what a real browser would keep from a reply: the cookie and the token. */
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

        async signIn(email: string, password = OLD_PASSWORD): Promise<void> {
            await this.init() // anonymous session and its CSRF token (401)
            const reply = this.keep(
                await this.request('POST', '/auth/login', {
                    body: { identifier: email, password },
                }),
            )
            expect(reply.status).toBe(200)
        }

        /** The step-up a sensitive action of the account asks for. */
        async reauth(password = OLD_PASSWORD): Promise<void> {
            const reply = await this.request('POST', '/auth/reauth', {
                body: { proof: 'password', password },
            })
            expect(reply.status).toBe(200)
        }
    }

    const signedIn = async (email: string): Promise<Browser> => {
        const browser = new Browser()
        await browser.signIn(email)
        return browser
    }

    const rowOf = async (id: UserId) => {
        const [row] = await db.select().from(users).where(eq(users.id, id))
        return row
    }

    const sessionIdOf = (browser: Browser): string => {
        const value = Buffer.from(browser.cookie ?? '', 'base64').toString()
        const parts = value.split('.')
        const sessionId = parts[1]
        if (sessionId === undefined) throw new Error('unexpected cookie format')
        return sessionId
    }

    beforeAll(async () => {
        await admin.connect()
        await redisClient.connect()

        const { routesHandler } = await import('#vendor/start/router.js')
        const { default: httpRoutes } = await import('#app/routes/http-routes.js')
        const server = await import('#vendor/start/server.js')
        stopServer = server.stopServer
        await server.initServer({
            middlewares: (await import('#app/middlewares/kernel.js')).appMiddlewares,
            httpRoutes: routesHandler(httpRoutes),
            wsRoutesByUrl: new Map(),
            sourceHttpRoutes: httpRoutes,
            sourceWsRoutes: [],
        } as never)
    })

    afterEach(() => {
        cleanup.fail = false
        vi.restoreAllMocks()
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

    describe('POST /auth/change-password', () => {
        it('revokes the other sessions and the old cookie, and renews the caller', async () => {
            const user = await insertUser('http-change')
            const a = await signedIn(user.email ?? '')
            const b = await signedIn(user.email ?? '')
            expect((await a.request('GET', '/main/init')).status).toBe(200)
            expect((await b.request('GET', '/main/init')).status).toBe(200)
            const oldCookie = a.cookie
            const oldCsrf = a.csrf
            await a.reauth()

            const reply = a.keep(
                await a.request('POST', '/auth/change-password', {
                    body: { newPassword: 'new-secret-456' },
                }),
            )

            expect(reply.status).toBe(200)
            expect(reply.body).toMatchObject({
                status: 'success',
                sessionRenewed: true,
                csrfToken: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
                wsToken: expect.any(String),
                wsUrl: expect.any(String),
            })
            expect(reply.setCookie).toBeDefined()
            expect(a.cookie).not.toBe(oldCookie)
            expect(a.csrf).not.toBe(oldCsrf)

            // The old cookie of A and B's cookie open nothing ...
            const stale = new Browser()
            stale.cookie = oldCookie
            expect((await stale.request('GET', '/main/init')).status).toBe(401)
            expect((await b.request('GET', '/main/init')).status).toBe(401)
            // ... the renewed session does, and only with its new CSRF token.
            expect((await a.request('GET', '/main/init')).status).toBe(200)
            const withOldCsrf = await a.request('POST', '/auth/logout', {
                body: {},
                csrf: oldCsrf ?? null,
            })
            expect(withOldCsrf.status).toBe(403)

            const row = await rowOf(user.id)
            expect(await validatePassword('new-secret-456', row?.password ?? '')).toBe(true)
            expect(row?.sessionToken).not.toBe(user.sessionToken)
        })

        // A request the browser sent with its old cookie while the change was in flight
        // is answered after the renewal. Its anonymous cookie would land over the renewed one and
        // sign this browser out; another browser's stale cookie still gets one (it is signed out).
        it('a late answer to the replaced cookie sets no cookie over the renewed one', async () => {
            const user = await insertUser('http-change-race')
            const a = await signedIn(user.email ?? '')
            const b = await signedIn(user.email ?? '')
            const oldCookie = a.cookie
            await a.reauth()

            const reply = a.keep(
                await a.request('POST', '/auth/change-password', {
                    body: { newPassword: 'new-secret-456' },
                }),
            )
            expect(reply.body).toMatchObject({ sessionRenewed: true })

            const inFlight = new Browser()
            inFlight.cookie = oldCookie
            const late = await inFlight.request('GET', '/notifications/unread-count')
            expect(late.status).toBe(401)
            expect(late.setCookie).toBeUndefined()
            a.keep(late)
            expect((await a.request('GET', '/main/init')).status).toBe(200)

            // The other browser is signed out and gets a working anonymous session.
            const other = b.keep(await b.request('GET', '/main/init'))
            expect(other.status).toBe(401)
            expect(other.setCookie).toBeDefined()
            const again = b.keep(
                await b.request('POST', '/auth/login', {
                    body: { identifier: user.email ?? '', password: 'new-secret-456' },
                }),
            )
            expect(again.status).toBe(200)
        })

        // A browser that lost the change's answer still holds the replaced cookie. Its
        // main/init (the session bootstrap) gives it a working anonymous session to sign in with.
        it('main/init with the replaced cookie still hands out an anonymous session', async () => {
            const user = await insertUser('http-change-lost')
            const a = await signedIn(user.email ?? '')
            const oldCookie = a.cookie
            await a.reauth()
            const reply = await a.request('POST', '/auth/change-password', {
                body: { newPassword: 'new-secret-456' },
            })
            expect(reply.body).toMatchObject({ sessionRenewed: true })

            const lost = new Browser()
            lost.cookie = oldCookie
            const init = lost.keep(await lost.request('GET', '/main/init'))
            expect(init.status).toBe(401)
            expect(init.setCookie).toBeDefined()
            const again = lost.keep(
                await lost.request('POST', '/auth/login', {
                    body: { identifier: user.email ?? '', password: 'new-secret-456' },
                }),
            )
            expect(again.status).toBe(200)
        })

        // feat-308 review: a browser that lost the change's answer starts an OAuth sign-in
        // straight away. The redirect stores the OAuth state in an anonymous session: its cookie
        // must reach the browser, or the callback finds no state.
        itWithModule('oauth')(
            'an OAuth start with the replaced cookie keeps the cookie of its stored state',
            async () => {
                const { oauthService } = await importModuleFile<{
                    oauthService: { getAuthorizationUrl: () => unknown }
                }>('#app/features/oauth/oauth-service.js')
                const { Result: R } = await import('better-result')
                vi.spyOn(oauthService, 'getAuthorizationUrl').mockReturnValue(
                    R.ok({
                        url: 'https://provider.test/authorize',
                        state: 'st',
                        codeVerifier: 'cv',
                    }),
                )
                const user = await insertUser('http-change-lost-oauth')
                const a = await signedIn(user.email ?? '')
                const oldCookie = a.cookie
                await a.reauth()
                await a.request('POST', '/auth/change-password', {
                    body: { newPassword: 'new-secret-456' },
                })

                const lost = new Browser()
                lost.cookie = oldCookie
                const started = await lost.request('GET', '/auth/oauth/google/redirect')
                expect(started.status).toBe(302)
                expect(started.setCookie).toBeDefined()
            },
        )

        // feat-308 review: a late answer that sets no cookie hands out no CSRF token either: the
        // client must not adopt the token of a session the browser never gets.
        it('a late 401 to the replaced cookie carries no CSRF token', async () => {
            const user = await insertUser('http-change-late-token')
            const a = await signedIn(user.email ?? '')
            const oldCookie = a.cookie
            await a.reauth()
            await a.request('POST', '/auth/change-password', {
                body: { newPassword: 'new-secret-456' },
            })

            const inFlight = new Browser()
            inFlight.cookie = oldCookie
            const late = await inFlight.request('GET', '/notifications/unread-count')
            expect(late.status).toBe(401)
            expect(late.setCookie).toBeUndefined()
            expect(late.body['csrfToken']).toBeUndefined()
        })

        it('keeps the sessions revoked when the Redis cleanup fails', async () => {
            const user = await insertUser('http-change-down')
            const a = await signedIn(user.email ?? '')
            const b = await signedIn(user.email ?? '')
            const bSessionId = sessionIdOf(b)
            await a.reauth()
            cleanup.fail = true

            const reply = a.keep(
                await a.request('POST', '/auth/change-password', {
                    body: { newPassword: 'new-secret-456' },
                }),
            )

            // The change succeeded and the caller is renewed ...
            expect(reply.status).toBe(200)
            expect(reply.body).toMatchObject({ status: 'success', sessionRenewed: true })
            // ... B's record is still in Redis, yet its very next request is refused.
            expect(await getSession(bSessionId, user.sessionToken)).not.toBeNull()
            cleanup.fail = false
            expect((await b.request('GET', '/main/init')).status).toBe(401)
        })

        it('lets exactly one of two concurrent changes win', async () => {
            const user = await insertUser('http-race')
            const a = await signedIn(user.email ?? '')
            const b = await signedIn(user.email ?? '')
            await a.reauth()
            await b.reauth()

            const [first, second] = await Promise.all([
                a.request('POST', '/auth/change-password', {
                    body: { newPassword: 'winner-one-111' },
                }),
                b.request('POST', '/auth/change-password', {
                    body: { newPassword: 'winner-two-222' },
                }),
            ])

            const replies = [first, second]
            expect(replies.filter((reply) => reply.status === 200)).toHaveLength(1)
            // The loser is a conflict or a session the winner has already revoked.
            const loser = replies.find((reply) => reply.status !== 200)
            expect([400, 401, 403, 409]).toContain(loser?.status)

            const winnerPassword = first.status === 200 ? 'winner-one-111' : 'winner-two-222'
            const loserPassword = first.status === 200 ? 'winner-two-222' : 'winner-one-111'
            const row = await rowOf(user.id)
            expect(await validatePassword(winnerPassword, row?.password ?? '')).toBe(true)
            expect(await validatePassword(loserPassword, row?.password ?? '')).toBe(false)
        })
    })

    describe('POST /account/sessions/revoke-others', () => {
        // As after a password change, the renewed caller is not signed out by a late
        // answer to its replaced cookie.
        it('a late answer to the replaced cookie sets no cookie over the renewed one', async () => {
            const user = await insertUser('http-revoke-others-race')
            const a = await signedIn(user.email ?? '')
            const b = await signedIn(user.email ?? '')
            const oldCookie = a.cookie
            await a.reauth()

            const reply = a.keep(
                await a.request('POST', '/account/sessions/revoke-others', { body: {} }),
            )
            expect(reply.status).toBe(200)
            expect(reply.body).toMatchObject({ sessionRenewed: true })

            const inFlight = new Browser()
            inFlight.cookie = oldCookie
            const late = await inFlight.request('GET', '/notifications/unread-count')
            expect(late.status).toBe(401)
            expect(late.setCookie).toBeUndefined()
            expect((await a.request('GET', '/main/init')).status).toBe(200)
            const other = await b.request('GET', '/main/init')
            expect(other.status).toBe(401)
            expect(other.setCookie).toBeDefined()
        })
    })

    describe('POST /auth/logout-all', () => {
        it('revokes every session, the caller included', async () => {
            const user = await insertUser('http-logout-all')
            const a = await signedIn(user.email ?? '')
            const b = await signedIn(user.email ?? '')
            const oldCookie = a.cookie

            const reply = a.keep(await a.request('POST', '/auth/logout-all', { body: {} }))

            expect(reply.status).toBe(200)
            expect(reply.body).toMatchObject({ status: 'success', csrfToken: expect.any(String) })
            expect((await b.request('GET', '/main/init')).status).toBe(401)
            const stale = new Browser()
            stale.cookie = oldCookie
            expect((await stale.request('GET', '/main/init')).status).toBe(401)
            // The caller now holds an anonymous session.
            expect((await a.request('GET', '/main/init')).status).toBe(401)
            expect((await rowOf(user.id))?.sessionToken).not.toBe(user.sessionToken)
        })

        // The caller's new anonymous session (its CSRF token came in the answer) is not
        // replaced by another one from a late answer to the cookie it presented.
        it('a late answer to the replaced cookie keeps the new anonymous session', async () => {
            const user = await insertUser('http-logout-all-race')
            const a = await signedIn(user.email ?? '')
            const oldCookie = a.cookie

            a.keep(await a.request('POST', '/auth/logout-all', { body: {} }))

            const inFlight = new Browser()
            inFlight.cookie = oldCookie
            const late = await inFlight.request('GET', '/notifications/unread-count')
            expect(late.status).toBe(401)
            expect(late.setCookie).toBeUndefined()
            const again = a.keep(
                await a.request('POST', '/auth/login', {
                    body: { identifier: user.email ?? '', password: OLD_PASSWORD },
                }),
            )
            expect(again.status).toBe(200)
        })

        // Once the token is rotated, a failed cleanup does not fail the request.
        it('answers 200 with a new anonymous session when the cleanup fails', async () => {
            const user = await insertUser('http-logout-all-down')
            const a = await signedIn(user.email ?? '')
            const b = await signedIn(user.email ?? '')
            const oldCookie = a.cookie
            const oldCsrf = a.csrf
            security.mockClear()
            cleanup.fail = true

            const reply = a.keep(await a.request('POST', '/auth/logout-all', { body: {} }))

            expect(reply.status).toBe(200)
            expect(reply.body).toMatchObject({
                status: 'success',
                deletedCount: 0,
                csrfToken: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
            })
            expect(reply.body['csrfToken']).not.toBe(oldCsrf)
            expect(reply.setCookie).toBeDefined()
            expect(a.cookie).not.toBe(oldCookie)
            expect(security).toHaveBeenCalledWith(user.id, 'logout_all')
            cleanup.fail = false
            // Redis is back, the records were never deleted, and none of them opens anything.
            expect((await b.request('GET', '/main/init')).status).toBe(401)
            const stale = new Browser()
            stale.cookie = oldCookie
            expect((await stale.request('GET', '/main/init')).status).toBe(401)
            expect((await a.request('GET', '/main/init')).status).toBe(401)
        })
    })

    describe('POST /auth/reset-password', () => {
        it('succeeds and revokes the sessions when the Redis cleanup fails', async () => {
            const user = await insertUser('http-reset')
            const b = await signedIn(user.email ?? '')
            const bSessionId = sessionIdOf(b)
            const rawToken = `reset-${crypto.randomUUID()}`
            const created = await passwordResetRepository.create({
                userId: user.id,
                // The address the link was mailed to.
                targetEmail: user.email!,
                tokenHash: createHash('sha256').update(rawToken).digest('hex') as TokenHash,
                expiresAt: new Date(Date.now() + 60_000),
            })
            const visitor = new Browser()
            await visitor.init() // anonymous session and its CSRF token
            cleanup.fail = true

            const reply = await visitor.request('POST', '/auth/reset-password', {
                body: {
                    token: rawToken,
                    password: 'reset-secret-789',
                    passwordConfirm: 'reset-secret-789',
                },
            })

            // The reset went through and the token is spent (a failed cleanup used to
            // return an error before it was marked used).
            expect(reply.status).toBe(200)
            expect(reply.body).toMatchObject({ status: 'success' })
            const [token] = await db
                .select()
                .from(passwordResetTokens)
                .where(eq(passwordResetTokens.id, created.id))
            expect(token?.usedAt).not.toBeNull()
            const row = await rowOf(user.id)
            expect(await validatePassword('reset-secret-789', row?.password ?? '')).toBe(true)

            // B's record is still in Redis, but its next request is already refused.
            expect(await getSession(bSessionId, user.sessionToken)).not.toBeNull()
            cleanup.fail = false
            expect((await b.request('GET', '/main/init')).status).toBe(401)
        })
    })

    // A reset link is single-use even when two requests carry it at once.
    describe('POST /auth/reset-password with one link twice at once', () => {
        it('lets exactly one request win, with the loser told the link was used', async () => {
            const user = await insertUser('http-reset-race')
            const rawToken = `reset-${crypto.randomUUID()}`
            await passwordResetRepository.create({
                userId: user.id,
                // The address the link was mailed to.
                targetEmail: user.email!,
                tokenHash: createHash('sha256').update(rawToken).digest('hex') as TokenHash,
                expiresAt: new Date(Date.now() + 60_000),
            })
            const first = new Browser()
            const second = new Browser()
            await Promise.all([first.init(), second.init()])

            const [one, two] = await Promise.all([
                first.request('POST', '/auth/reset-password', {
                    body: {
                        token: rawToken,
                        password: 'winner-one-111',
                        passwordConfirm: 'winner-one-111',
                    },
                }),
                second.request('POST', '/auth/reset-password', {
                    body: {
                        token: rawToken,
                        password: 'winner-two-222',
                        passwordConfirm: 'winner-two-222',
                    },
                }),
            ])

            const replies = [one, two]
            expect(replies.filter((reply) => reply.status === 200)).toHaveLength(1)
            const loser = replies.find((reply) => reply.status !== 200)
            expect(loser?.status).toBe(400)
            expect(loser?.body).toMatchObject({ status: 'error', reason: 'used_token' })

            const winnerPassword = one.status === 200 ? 'winner-one-111' : 'winner-two-222'
            const loserPassword = one.status === 200 ? 'winner-two-222' : 'winner-one-111'
            const row = await rowOf(user.id)
            expect(await validatePassword(winnerPassword, row?.password ?? '')).toBe(true)
            expect(await validatePassword(loserPassword, row?.password ?? '')).toBe(false)
        })
    })

    describe('when the database cannot answer', () => {
        it('answers 503 instead of serving the Redis record, then recovers', async () => {
            const user = await insertUser('http-db-down')
            const a = await signedIn(user.email ?? '')
            vi.spyOn(userRepository, 'findSessionToken').mockRejectedValue(
                new Error('connection terminated'),
            )

            const reply = await a.request('GET', '/main/init')

            expect(reply.status).toBe(503)
            expect(reply.body).toMatchObject({ status: 'error', code: 'service_unavailable' })
            expect(reply.headers.get('retry-after')).toBe('1')
            expect(JSON.stringify(reply.body)).not.toContain('connection terminated')

            vi.restoreAllMocks()
            expect((await a.request('GET', '/main/init')).status).toBe(200)
        })

        // A table lock makes the lookup hang the way a stuck database does; the session
        // check pool cancels the statement at the deadline (statement_timeout).
        it('answers 503 within the deadline when the lookup hangs, then recovers', async () => {
            const user = await insertUser('http-db-hang')
            const a = await signedIn(user.email ?? '')
            const holder = new pg.Client({
                host: databaseConfig.host,
                port: databaseConfig.port,
                user: databaseConfig.user,
                password: databaseConfig.password,
                database: databaseConfig.database,
            })
            await holder.connect()
            await holder.query('begin')
            await holder.query('lock table users in access exclusive mode')
            try {
                const started = Date.now()
                const reply = await a.request('GET', '/main/init')

                expect(reply.status).toBe(503)
                expect(reply.body).toMatchObject({ code: 'service_unavailable' })
                expect(reply.headers.get('retry-after')).toBe('1')
                // SESSION_TOKEN_CHECK_TIMEOUT_MS is 400 in this suite.
                expect(Date.now() - started).toBeGreaterThanOrEqual(300)
                expect(Date.now() - started).toBeLessThan(2000)
            } finally {
                await holder.query('rollback')
                await holder.end()
            }

            expect((await a.request('GET', '/main/init')).status).toBe(200)
        })
    })
})
