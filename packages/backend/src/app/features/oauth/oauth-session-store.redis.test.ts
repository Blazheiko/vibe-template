import type { Redis } from 'ioredis'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import {
    cleanupTestRedis,
    createTestRedis,
    hasRedis,
} from '../../../test-support/redis-test-client.js'

// The OAuth part of vendor/utils/session/session-store.redis.test.ts (the `oauth` module), on a
// real Redis with the production main-client contract:
// - the OAuth redirect stops with 401 when its session vanished, instead of a state never stored;
// - (feat-119, F2) an OAuth callback whose session a logout deleted after it was read signs nobody
//   in, and its state is consumed by one callback only.
// The users table is a Map here, as in logout-all.redis.test.ts.

const { PREFIX } = vi.hoisted(() => {
    process.env['APP_KEY'] ??= 'k'.repeat(16) + '3f9a1c7e5b2d4f60'
    process.env['CSRF_ENFORCE'] = 'true'
    process.env['CSRF_ALLOWED_ORIGINS'] = 'https://app.test'
    return { PREFIX: `test:${crypto.randomUUID()}:` }
})

// child() returns the same mock: request loggers are children of children
// (context, then session_web binds userId).
const silent = {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
    child: (): unknown => silent,
}
vi.mock('#logger', () => ({ default: silent }))
vi.mock('#vendor/utils/logger.js', () => ({ default: silent }))

const security = vi.hoisted(() => vi.fn())
const oauthUrl = vi.hoisted(() => vi.fn())
const oauthCallback = vi.hoisted(() => vi.fn())
vi.mock('#app/features/oauth/oauth-service.js', async (importActual) => {
    const actual = await importActual<{ oauthService: object }>()
    return {
        ...actual,
        oauthService: {
            ...actual.oauthService,
            getAuthorizationUrl: oauthUrl,
            handleCallback: oauthCallback,
        },
    }
})
vi.mock('#app/features/notifications/user-notification-service.js', () => ({
    userNotificationService: { security, supportReply: vi.fn() },
}))

// users.sessionToken by user id: what logout-all rotates and the guard compares.
const fakeUsers = vi.hoisted(() => ({ tokens: new Map<string, string>() }))
vi.mock('#app/shared/auth/password-reset-repository.js', async (importActual) => ({
    ...(await importActual<Record<string, unknown>>()),
    passwordResetRepository: { invalidatePendingByUserId: () => Promise.resolve(0) },
}))
vi.mock('#app/shared/user/user-repository.js', async (importActual) => ({
    ...(await importActual<Record<string, unknown>>()),
    userRepository: {
        findSessionToken: (id: bigint) => Promise.resolve(fakeUsers.tokens.get(String(id))),
        update: (id: bigint, data: { sessionToken?: string }) => {
            if (data.sessionToken !== undefined) {
                fakeUsers.tokens.set(String(id), data.sessionToken)
            }
            return Promise.resolve({ id })
        },
        // logout-all rotates only while the presented token is current.
        updateIfSessionToken: (id: bigint, expected: string, data: { sessionToken?: string }) => {
            if (fakeUsers.tokens.get(String(id)) !== expected) return Promise.resolve(undefined)
            if (data.sessionToken !== undefined) {
                fakeUsers.tokens.set(String(id), data.sessionToken)
            }
            // A user row has a phone column; these users have none (feat-121 reads it).
            return Promise.resolve({ id, phone: null })
        },
    },
}))
// logout-all rotates the token and retires the reset links in one transaction; there is no
// database in this suite.
vi.mock('#database/transaction.js', () => ({
    withTransaction: <T>(work: (tx: unknown) => Promise<T>): Promise<T> => work({}),
}))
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
    return {
        default: client,
        redisHealth,
        withRedis: createWithRedis(client, redisHealth),
    }
})

const { default: client, redisHealth } = (await import('#database/redis.js')) as unknown as {
    default: Redis
    redisHealth: { stop(): void }
}
const storage = await import('#vendor/utils/session/redis-session-storage.js')
const { createSignedToken } = await import('#vendor/utils/session/token-handler.js')
const { default: sessionConfig } = await import('#config/session.js')
const { default: executeMiddlewares } =
    await import('#vendor/utils/middlewares/core/execute-httpMiddlewares.js')
// The application's kernel, as initServer receives it in src/index.ts.
const { appMiddlewares } = await import('#app/http/kernel.js')
const { default: createContext } = await import('#vendor/utils/context/http-context.js')
const { createResponseData } = await import('#vendor/utils/network/response-data.js')
const { registerSessionTokenChecker } = await import('#vendor/utils/session/session-token-check.js')
const { checkSessionTokenText } = await import('#app/shared/auth/session-token-check.js')

registerSessionTokenChecker(checkSessionTokenText)

const admin = createTestRedis(PREFIX)
const USER_TOKEN = 'sessionStoreToken001'
const CSRF = 'c'.repeat(43)

const save = (id: string, over: { createdAt?: string; data?: Record<string, unknown> } = {}) =>
    storage.saveSession({
        id,
        data: { userId: '42', userToken: USER_TOKEN, csrfToken: CSRF, ...over.data },
        createdAt: over.createdAt ?? new Date().toISOString(),
    })

const recordOf = async (id: string) => {
    const json = await admin.get(`session:${USER_TOKEN}:${id}`)
    return json === null ? null : (JSON.parse(json) as { data: Record<string, unknown> })
}

/** Context of a request with the session cookie and CSRF header. */
const createRequest = (sessionId = 'current', options: { allowInRecovery?: boolean } = {}) => {
    const cookie = createSignedToken(`${USER_TOKEN}.${sessionId}`)
    const responseData = createResponseData()
    const context = createContext(
        {
            method: 'post',
            ip: '127.0.0.1',
            params: {},
            payload: {},
            query: null,
            headers: new Map([
                ['origin', 'https://app.test'],
                ['x-csrf-token', CSRF],
            ]),
            contentType: 'application/json',
            cookies: new Map([[sessionConfig.cookieName, cookie]]),
            isJson: true,
            files: null,
            hasFile: () => false,
            // What the route lets a recovery session do (the router sets it).
            ...(options.allowInRecovery === true ? { allowInRecovery: true } : {}),
        } as never,
        responseData,
    )
    return { context, responseData }
}

beforeAll(async () => {
    if (!hasRedis) return
    await admin.connect()
    await client.connect()
})
beforeEach(async () => {
    if (!hasRedis) return
    vi.restoreAllMocks()
    security.mockClear()
    fakeUsers.tokens.set('42', USER_TOKEN)
    await cleanupTestRedis(admin)
})
afterAll(async () => {
    if (!hasRedis) return
    await cleanupTestRedis(admin)
    redisHealth.stop()
    client.disconnect(false)
    await admin.quit()
})

describe.skipIf(!hasRedis)('the OAuth redirect with a vanishing record (feat-111)', () => {
    it('the OAuth redirect answers 401 and stores nothing when its session vanished', async () => {
        await save('oauth')
        const { Result } = await import('better-result')
        oauthUrl.mockReturnValue(
            Result.ok({ url: 'https://provider.test/auth', state: 's', codeVerifier: 'v' }),
        )
        const { default: OAuthController } = await import('#app/features/oauth/oauth-controller.js')
        const request = createRequest('oauth')
        request.context.httpData.params = { provider: 'google' }
        expect(
            await executeMiddlewares(['session_web'], request.context, appMiddlewares.http),
        ).toBe(true)
        // A logout in another tab, after this request restored the session.
        await admin.del(`session:${USER_TOKEN}:oauth`)

        const payload = await OAuthController.redirect(request.context as never)

        expect(request.responseData.status).toBe(401)
        expect(payload).toMatchObject({ code: 'unauthorized', reason: 'session_revoked' })
        expect(request.responseData.headers.some((h) => h.name === 'Location')).toBe(false)
        expect(await recordOf('oauth')).toBeNull()
    })
})

describe.skipIf(!hasRedis)('OAuth callback after a logout in another tab (feat-119, F2)', () => {
    it('state read, then logout: no sign-in, no new signed-in session', async () => {
        await save('cb', {
            data: { oauthState: 'state-1', oauthCodeVerifier: 'verifier', oauthProvider: 'google' },
        })
        const { default: OAuthController } = await import('#app/features/oauth/oauth-controller.js')
        const request = createRequest('cb')
        request.context.httpData.params = { provider: 'google' }
        request.context.httpData.query = { code: 'code-1', state: 'state-1' } as never
        expect(
            await executeMiddlewares(['session_web'], request.context, appMiddlewares.http),
        ).toBe(true)
        // The barrier: this request has read the state; the logout lands now.
        await admin.del(`session:${USER_TOKEN}:cb`)

        const payload = await OAuthController.callback(request.context as never)

        expect(oauthCallback).not.toHaveBeenCalled()
        expect(request.responseData.status).toBe(302)
        expect(payload).toMatchObject({ code: 'unauthorized', reason: 'session_revoked' })
        // Nothing was signed in: the deleted record stays deleted and no other appeared.
        expect(await recordOf('cb')).toBeNull()
        expect(await admin.keys(`session:${USER_TOKEN}:*`)).toEqual([])
    })

    it('with the session intact, the state is consumed before the sign-in runs', async () => {
        await save('cb-ok', {
            data: { oauthState: 'state-1', oauthCodeVerifier: 'verifier', oauthProvider: 'google' },
        })
        const { Result } = await import('better-result')
        let stateDuringSignIn: unknown = 'not called'
        oauthCallback.mockImplementation(async () => {
            stateDuringSignIn = (await recordOf('cb-ok'))?.data['oauthState']
            return Result.ok({ redirectUrl: '/?oauth=success' })
        })
        const { default: OAuthController } = await import('#app/features/oauth/oauth-controller.js')
        const request = createRequest('cb-ok')
        request.context.httpData.params = { provider: 'google' }
        request.context.httpData.query = { code: 'code-1', state: 'state-1' } as never
        expect(
            await executeMiddlewares(['session_web'], request.context, appMiddlewares.http),
        ).toBe(true)

        await OAuthController.callback(request.context as never)

        expect(oauthCallback).toHaveBeenCalledTimes(1)
        expect(stateDuringSignIn).toBeUndefined()
        expect(request.responseData.status).toBe(302)
    })
})

describe.skipIf(!hasRedis)(
    'OAuth state is consumed by one callback only (review of feat-119)',
    () => {
        const callbackRequest = (id: string, state: string) => {
            const request = createRequest(id)
            request.context.httpData.params = { provider: 'google' }
            request.context.httpData.query = { code: 'code-1', state } as never
            return request
        }

        it('two callbacks with the same state: exactly one goes on', async () => {
            await save('twice', {
                data: { oauthState: 'A', oauthCodeVerifier: 'vA', oauthProvider: 'google' },
            })
            const { Result } = await import('better-result')
            oauthCallback.mockResolvedValue(Result.ok({ redirectUrl: '/?oauth=success' }))
            const { default: OAuthController } =
                await import('#app/features/oauth/oauth-controller.js')
            const first = callbackRequest('twice', 'A')
            const second = callbackRequest('twice', 'A')
            // Both read the session (snapshot A) before either consumes it.
            expect(
                await executeMiddlewares(['session_web'], first.context, appMiddlewares.http),
            ).toBe(true)
            expect(
                await executeMiddlewares(['session_web'], second.context, appMiddlewares.http),
            ).toBe(true)

            const payloads = await Promise.all([
                OAuthController.callback(first.context as never),
                OAuthController.callback(second.context as never),
            ])

            expect(oauthCallback).toHaveBeenCalledTimes(1)
            expect(payloads.filter((payload) => payload.status === 'success')).toHaveLength(1)
            expect(payloads).toContainEqual(
                expect.objectContaining({ message: 'OAuth state was already used or replaced' }),
            )
            expect((await recordOf('twice'))?.data['oauthState']).toBeUndefined()
        })

        it('a late callback with state A after a new start wrote B: it stops and B stays', async () => {
            await save('replaced', {
                data: { oauthState: 'A', oauthCodeVerifier: 'vA', oauthProvider: 'google' },
            })
            const { default: OAuthController } =
                await import('#app/features/oauth/oauth-controller.js')
            const late = callbackRequest('replaced', 'A')
            expect(
                await executeMiddlewares(['session_web'], late.context, appMiddlewares.http),
            ).toBe(true)
            // A new OAuth start in another tab, after the late callback read A.
            await storage.updateSessionData(
                'replaced',
                { oauthState: 'B', oauthCodeVerifier: 'vB', oauthProvider: 'google' },
                USER_TOKEN,
            )

            const payload = await OAuthController.callback(late.context as never)

            expect(oauthCallback).not.toHaveBeenCalled()
            expect(payload).toMatchObject({ message: 'OAuth state was already used or replaced' })
            expect((await recordOf('replaced'))?.data).toMatchObject({
                oauthState: 'B',
                oauthCodeVerifier: 'vB',
                oauthProvider: 'google',
            })
        })

        // feat-200 (L-7): the state belongs to the provider it was issued for.
        it('a state issued for another provider is refused and stays for its own callback', async () => {
            await save('mixup', {
                data: { oauthState: 'A', oauthCodeVerifier: 'vA', oauthProvider: 'github' },
            })
            const { default: OAuthController } =
                await import('#app/features/oauth/oauth-controller.js')
            // The callback of google, with the state the session holds for github.
            const wrong = callbackRequest('mixup', 'A')
            expect(
                await executeMiddlewares(['session_web'], wrong.context, appMiddlewares.http),
            ).toBe(true)

            const payload = await OAuthController.callback(wrong.context as never)

            expect(oauthCallback).not.toHaveBeenCalled()
            expect(payload).toMatchObject({ message: 'OAuth state mismatch' })
            expect((await recordOf('mixup'))?.data).toMatchObject({
                oauthState: 'A',
                oauthCodeVerifier: 'vA',
                oauthProvider: 'github',
            })
        })
    },
)
