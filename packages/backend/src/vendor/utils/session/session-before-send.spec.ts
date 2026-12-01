import { beforeEach, describe, expect, it, vi } from 'vitest'

// beforeSend runs after the handler: a Redis failure there must not replace the
// handler's result, only hold back the cookie it could not confirm.

const storage = vi.hoisted(() => ({
    saveSession: vi.fn(),
    // feat-233: a sign-in writes the record with its index member and meta field.
    createSignedInSession: vi.fn(),
    touchSession: vi.fn(() => Promise.resolve(true)),
    releaseCookieRefresh: vi.fn(),
    getSession: vi.fn(),
    updateSessionData: vi.fn(),
    changeSessionData: vi.fn(),
    destroySession: vi.fn(),
    destroyAllSessions: vi.fn(() => Promise.resolve({ deleted: 0, complete: true })),
    claimCookieRefresh: vi.fn(),
    markCookieIssued: vi.fn(),
    sessionExists: vi.fn(),
    markAnonSessionSuperseded: vi.fn(),
    anonSessionSuperseded: vi.fn(),
    anonSessionSignedIn: vi.fn(),
    markSessionReplaced: vi.fn(),
    sessionReplaced: vi.fn((): Promise<boolean> => Promise.resolve(false)),
}))
const logger = vi.hoisted(() => {
    const value: Record<string, unknown> = {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
        debug: vi.fn(),
    }
    value['child'] = () => value
    return value as { info: ReturnType<typeof vi.fn>; warn: ReturnType<typeof vi.fn> }
})

vi.hoisted(() => {
    process.env['APP_KEY'] ??= 'k'.repeat(16) + '3f9a1c7e5b2d4f60'
})
vi.mock('#vendor/utils/session/redis-session-storage.js', () => storage)
vi.mock('#vendor/utils/logger.js', () => ({ default: logger }))
vi.mock('#logger', () => ({ default: logger }))

const { sessionHandler } = await import('./session-handler.js')
const { registerSessionTokenChecker } = await import('./session-token-check.js')

// The sessionToken check has its own spec (session-revocation.spec.ts): here every
// session is current.
registerSessionTokenChecker(() => Promise.resolve('ok'))
const { createSignedToken, createAnonSessionToken } = await import('./token-handler.js')
const { createResponseData } = await import('#vendor/utils/network/response-data.js')
const { default: createContext } = await import('#vendor/utils/context/http-context.js')
const { default: sessionConfig } = await import('#config/session.js')

class RedisDown extends Error {}

const USER_TOKEN = 'beforeSendToken0001'

const run = async () => {
    const responseData = createResponseData()
    const context = createContext(
        { method: 'post', headers: new Map(), cookies: new Map() } as never,
        responseData,
    )
    await sessionHandler(context, createSignedToken(`${USER_TOKEN}.s1`), undefined)
    return context
}

describe('session beforeSend', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        storage.getSession.mockResolvedValue({
            id: 's1',
            data: { userId: '7', userToken: USER_TOKEN, csrfToken: 'c'.repeat(43) },
            createdAt: new Date().toISOString(),
        })
        storage.claimCookieRefresh.mockResolvedValue(true)
    })

    it('a refresh claims the marker and does not write the session', async () => {
        const context = await run()

        expect(storage.claimCookieRefresh).toHaveBeenCalledWith('s1', 3600)
        expect(storage.updateSessionData).not.toHaveBeenCalled()
        expect(storage.saveSession).not.toHaveBeenCalled()
        expect(context.responseData.cookies.has(sessionConfig.cookieName)).toBe(true)
    })

    it('keeps the cookie while the session exists', async () => {
        storage.sessionExists.mockResolvedValue(true)
        const context = await run()

        await context.session.beforeSend?.()

        expect(context.responseData.cookies.has(sessionConfig.cookieName)).toBe(true)
    })

    it('drops the cookie of a session deleted meanwhile', async () => {
        storage.sessionExists.mockResolvedValue(false)
        const context = await run()

        await context.session.beforeSend?.()

        expect(context.responseData.cookies.has(sessionConfig.cookieName)).toBe(false)
    })

    it('on a Redis failure drops the cookie, logs, and does not throw', async () => {
        storage.sessionExists.mockRejectedValue(new Error('Redis down'))
        const context = await run()

        await expect(context.session.beforeSend?.()).resolves.toBeUndefined()

        expect(context.responseData.cookies.has(sessionConfig.cookieName)).toBe(false)
        expect(logger.warn).toHaveBeenCalledWith(
            expect.anything(),
            'Session cookie refresh skipped: session check failed',
        )
    })

    it('no refresh due: no cookie and no beforeSend', async () => {
        storage.claimCookieRefresh.mockResolvedValue(false)
        const context = await run()

        expect(context.responseData.cookies.has(sessionConfig.cookieName)).toBe(false)
        expect(context.session.beforeSend).toBeUndefined()
    })

    it('a request without a cookie gets a cookie-held session: nothing is stored', async () => {
        const responseData = createResponseData()
        const context = createContext(
            { method: 'get', headers: new Map(), cookies: new Map() } as never,
            responseData,
        )

        await sessionHandler(context, undefined, undefined)

        expect(storage.saveSession).not.toHaveBeenCalled()
        expect(storage.markCookieIssued).not.toHaveBeenCalled()
        expect(context.session.sessionInfo?.data.csrfToken).toEqual(expect.any(String))
        expect(responseData.cookies.has(sessionConfig.cookieName)).toBe(true)
    })

    it('a failed marker write does not fail the login', async () => {
        storage.markCookieIssued.mockRejectedValue(new Error('Redis down'))
        const responseData = createResponseData()
        const context = createContext(
            { method: 'post', headers: new Map(), cookies: new Map() } as never,
            responseData,
        )
        await sessionHandler(context, undefined, undefined)

        await expect(
            context.auth.login('7', 'markerUserToken001', { method: 'password' }),
        ).resolves.not.toBeNull()

        expect(storage.createSignedInSession).toHaveBeenCalledOnce()
        expect(context.auth.getUserId()).toBe('7')
        expect(responseData.cookies.has(sessionConfig.cookieName)).toBe(true)
        expect(logger.warn).toHaveBeenCalledWith(
            expect.anything(),
            'Cookie refresh marker not set for a new session',
        )
    })

    it('a failed check holds back a re-issued anonymous cookie', async () => {
        storage.anonSessionSuperseded.mockRejectedValue(new RedisDown())
        const responseData = createResponseData()
        const context = createContext(
            { method: 'get', headers: new Map(), cookies: new Map() } as never,
            responseData,
        )
        const aged = createAnonSessionToken({
            sessionId: 'anon-1',
            csrfToken: 'a'.repeat(43),
            issuedAt: Math.floor(Date.now() / 1000) - 16 * 60,
        })
        await sessionHandler(context, aged, undefined)
        expect(responseData.cookies.has(sessionConfig.cookieName)).toBe(true)

        await expect(context.session.beforeSend?.()).resolves.toBeUndefined()

        expect(responseData.cookies.has(sessionConfig.cookieName)).toBe(false)
        expect(logger.warn).toHaveBeenCalledWith(
            expect.anything(),
            'Anonymous cookie refresh skipped: session check failed',
        )
    })

    it('a failed check holds back the cookie of a move to Redis', async () => {
        storage.anonSessionSignedIn.mockRejectedValue(new RedisDown())
        const responseData = createResponseData()
        const context = createContext(
            { method: 'post', headers: new Map(), cookies: new Map() } as never,
            responseData,
        )
        await sessionHandler(context, undefined, undefined)
        await context.session.updateSessionData({ oauthState: 's' })
        expect(storage.saveSession).toHaveBeenCalledOnce()

        await expect(context.session.beforeSend?.()).resolves.toBeUndefined()

        expect(responseData.cookies.has(sessionConfig.cookieName)).toBe(false)
        expect(logger.warn).toHaveBeenCalledWith(
            expect.anything(),
            'Stored anonymous cookie held back: session check failed',
        )
    })
})

// feat-088: a storage failure in auth.login / logout / logoutAll propagates without a
// log record here; the service turns it into an AppError and the controller logs it
// once (reportAppError), so one failure is one error record, not two.
// feat-094: a request that replaces its own session keeps the cookie it set. Both
// guards were untested before the RequestSession refactor.
describe('session beforeSend after the request replaced its own session', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        storage.getSession.mockResolvedValue({
            id: 's1',
            data: { userId: '7', userToken: USER_TOKEN, csrfToken: 'c'.repeat(43) },
            createdAt: new Date().toISOString(),
        })
    })

    it('keeps the anonymous cookie of a logout over a refreshed signed-in cookie', async () => {
        storage.claimCookieRefresh.mockResolvedValue(true)
        const context = await run()

        await context.auth.logout()
        const anonymousCookie = context.responseData.cookies.get(sessionConfig.cookieName)
        // The old session is gone now; checking it again must not drop the new cookie.
        storage.sessionExists.mockResolvedValue(false)
        await context.session.beforeSend?.()

        expect(context.responseData.cookies.get(sessionConfig.cookieName)).toBe(anonymousCookie)
        expect(storage.sessionExists).not.toHaveBeenCalled()
    })

    it('keeps the login cookie after the anonymous session was moved to Redis', async () => {
        const responseData = createResponseData()
        const context = createContext(
            { method: 'post', headers: new Map(), cookies: new Map() } as never,
            responseData,
        )
        await sessionHandler(context, undefined, undefined)
        await context.session.updateSessionData({ oauthState: 's' })

        await context.auth.login('7', USER_TOKEN, { method: 'password' })
        const loginCookie = responseData.cookies.get(sessionConfig.cookieName)
        // The login itself marked the old anonymous session; that must not undo its cookie.
        storage.anonSessionSignedIn.mockResolvedValue(true)
        await context.session.beforeSend?.()

        expect(responseData.cookies.get(sessionConfig.cookieName)).toBe(loginCookie)
        expect(storage.anonSessionSignedIn).not.toHaveBeenCalled()
    })
})

// feat-308: a request that presented a session another request of the same browser replaced
// (a password change, logout-all) answers after that one. Its anonymous cookie would replace
// the new session's cookie in the browser.
describe('a late answer to a replaced session', () => {
    const stale = async (httpData: Record<string, unknown> = {}) => {
        storage.getSession.mockResolvedValue(null)
        const responseData = createResponseData()
        const context = createContext(
            { method: 'get', headers: new Map(), cookies: new Map(), ...httpData } as never,
            responseData,
        )
        await sessionHandler(context, createSignedToken(`${USER_TOKEN}.s1`), undefined)
        expect(responseData.cookies.has(sessionConfig.cookieName)).toBe(true)
        await expect(context.session.beforeSend?.() ?? Promise.resolve()).resolves.toBeUndefined()
        return context
    }

    beforeEach(() => {
        vi.clearAllMocks()
        storage.sessionReplaced.mockResolvedValue(false)
    })

    it('sets no cookie when the session was replaced for its browser', async () => {
        storage.sessionReplaced.mockResolvedValue(true)
        const context = await stale()

        expect(storage.sessionReplaced).toHaveBeenCalledWith('s1')
        expect(context.responseData.cookies.has(sessionConfig.cookieName)).toBe(false)
    })

    it('a session revoked without a replacement (another browser) gets its cookie', async () => {
        const context = await stale()

        expect(context.responseData.cookies.has(sessionConfig.cookieName)).toBe(true)
    })

    it('the session bootstrap route (main/init) always gets its cookie', async () => {
        storage.sessionReplaced.mockResolvedValue(true)
        const context = await stale({ sessionBootstrap: true })

        expect(storage.sessionReplaced).not.toHaveBeenCalled()
        expect(context.responseData.cookies.has(sessionConfig.cookieName)).toBe(true)
    })

    it('a failed check holds the cookie back', async () => {
        storage.sessionReplaced.mockRejectedValue(new RedisDown())
        const context = await stale()

        expect(context.responseData.cookies.has(sessionConfig.cookieName)).toBe(false)
        expect(logger.warn).toHaveBeenCalledWith(
            expect.anything(),
            'Cookie of a replaced session held back: session check failed',
        )
    })

    it('keeps the cookie of a sign-in made by the late request itself', async () => {
        storage.sessionReplaced.mockResolvedValue(true)
        storage.getSession.mockResolvedValue(null)
        const context = await run()

        await context.auth.login('7', USER_TOKEN, { method: 'password' })
        const loginCookie = context.responseData.cookies.get(sessionConfig.cookieName)
        await context.session.beforeSend?.()

        expect(context.responseData.cookies.get(sessionConfig.cookieName)).toBe(loginCookie)
    })

    it('a sign-out marks the session it replaces', async () => {
        storage.getSession.mockResolvedValue({
            id: 's1',
            data: { userId: '7', userToken: USER_TOKEN, csrfToken: 'c'.repeat(43) },
            createdAt: new Date().toISOString(),
        })
        const context = await run()

        await context.auth.logout()

        expect(storage.markSessionReplaced).toHaveBeenCalledWith('s1', 900)
    })
})

// feat-095 (code review): a cookie naming a session that is no longer in Redis starts a
// new anonymous session; it must live in the anonymous namespace from the first write on.
describe('a cookie of a missing session', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        storage.getSession.mockResolvedValue(null)
        storage.updateSessionData.mockResolvedValue(null)
    })

    it('starts an anonymous session whose later changes address the anonymous namespace', async () => {
        const context = await run()
        expect(context.auth.check()).toBe(false)

        await context.session.updateSessionData({ oauthState: 'first' })
        expect(storage.saveSession).toHaveBeenCalledOnce()

        await context.session.updateSessionData({ oauthState: 'second' })

        expect(storage.updateSessionData).toHaveBeenCalledWith(
            context.session.sessionInfo?.id,
            { oauthState: 'second' },
            'anon_session',
        )
    })
})

describe('session auth methods on a storage failure', () => {
    const loggerError = (logger as unknown as { error: ReturnType<typeof vi.fn> }).error

    beforeEach(() => {
        vi.clearAllMocks()
        storage.getSession.mockResolvedValue({
            id: 's1',
            data: { userId: '7', userToken: USER_TOKEN, csrfToken: 'c'.repeat(43) },
            createdAt: new Date().toISOString(),
        })
        storage.claimCookieRefresh.mockResolvedValue(false)
    })

    it('auth.login rejects and leaves the logging to the caller', async () => {
        const context = await run()
        storage.createSignedInSession.mockRejectedValue(new RedisDown('save failed'))

        await expect(context.auth.login('7', USER_TOKEN, { method: 'password' })).rejects.toThrow(
            'save failed',
        )
        expect(loggerError).not.toHaveBeenCalled()
    })

    it('auth.logout rejects and leaves the logging to the caller', async () => {
        const context = await run()
        storage.destroySession.mockRejectedValue(new RedisDown('destroy failed'))

        await expect(context.auth.logout()).rejects.toThrow('destroy failed')
        expect(loggerError).not.toHaveBeenCalled()
    })

    // feat-101: the caller has rotated the sessionToken, so the request must leave signed
    // out whatever the cleanup does; destroyAllSessions reports an unavailable Redis as
    // complete: false and throws only on a bug.
    const expectAnonymous = (context: Awaited<ReturnType<typeof run>>): void => {
        expect(context.auth.check()).toBe(false)
        expect(context.auth.getUserId()).toBeNull()
        const cookie = context.responseData.cookies.get(sessionConfig.cookieName)
        expect(cookie).toBeDefined()
        expect(JSON.stringify(cookie)).not.toContain(USER_TOKEN)
        expect(context.session.sessionInfo?.id).not.toBe('s1')
        expect(context.session.sessionInfo?.data.csrfToken).not.toBe('c'.repeat(43))
    }

    it('auth.logoutAll rejects on a bug, leaves the logging to the caller, and still signs out', async () => {
        const context = await run()
        storage.destroyAllSessions.mockRejectedValue(new TypeError('destroy all failed'))

        await expect(context.auth.logoutAll()).rejects.toThrow('destroy all failed')
        expect(loggerError).not.toHaveBeenCalled()
        expectAnonymous(context)
    })

    it('auth.logoutAll passes on an incomplete cleanup and signs out', async () => {
        const context = await run()
        storage.destroyAllSessions.mockResolvedValue({ deleted: 1, complete: false })

        await expect(context.auth.logoutAll()).resolves.toEqual({ deleted: 1, complete: false })
        expect(storage.destroyAllSessions).toHaveBeenCalledWith(USER_TOKEN)
        expectAnonymous(context)
    })
})

// feat-101: the re-sent cookie of a stored session lives as long as its Redis record. A
// stored anonymous session presents the anon_session namespace as its user token.
describe('the lifetime of a re-sent stored session cookie', () => {
    const restoreWith = async (cookieUserToken: string, data: Record<string, unknown>) => {
        storage.getSession.mockResolvedValue({
            id: 's1',
            data: { csrfToken: 'c'.repeat(43), ...data },
            createdAt: new Date().toISOString(),
        })
        const responseData = createResponseData()
        const context = createContext(
            { method: 'get', headers: new Map(), cookies: new Map() } as never,
            responseData,
        )
        await sessionHandler(context, createSignedToken(`${cookieUserToken}.s1`), undefined)
        return responseData.cookies.get(sessionConfig.cookieName)
    }

    beforeEach(() => {
        vi.clearAllMocks()
        // The refresh is due, so the cookie is sent again on this request.
        storage.claimCookieRefresh.mockResolvedValue(true)
    })

    it('a stored anonymous session gets the anonymous lifetime', async () => {
        expect(sessionConfig.anonAgeSeconds).not.toBe(sessionConfig.ageSeconds)

        const cookie = await restoreWith('anon_session', {})

        expect(cookie?.maxAge).toBe(sessionConfig.anonAgeSeconds)
    })

    it('a signed-in session gets the full lifetime', async () => {
        const cookie = await restoreWith(USER_TOKEN, { userId: '7', userToken: USER_TOKEN })

        expect(cookie?.maxAge).toBe(sessionConfig.ageSeconds)
    })
})

// feat-233 (Р3, Р4): the device written at sign-in, and lastSeenAt riding on the hourly refresh.
describe('session device and lastSeenAt', () => {
    const stored = {
        id: 's1',
        data: {
            userId: '7',
            userToken: USER_TOKEN,
            csrfToken: 'c'.repeat(43),
            device: {
                publicId: 'p'.repeat(22),
                ip: '198.51.100.1',
                userAgent: 'Old UA',
                method: 'oauth',
                provider: 'github',
                signedInAt: '2026-11-01T00:00:00.000Z',
            },
        },
        createdAt: new Date().toISOString(),
    }

    beforeEach(() => {
        vi.clearAllMocks()
        storage.getSession.mockResolvedValue(stored)
        storage.touchSession.mockResolvedValue(true)
        // Earlier suites left failures behind; these tests sign in.
        storage.destroySession.mockResolvedValue(true)
        storage.createSignedInSession.mockResolvedValue(undefined)
        storage.markCookieIssued.mockResolvedValue(undefined)
        storage.markAnonSessionSuperseded.mockResolvedValue(undefined)
    })

    it('a due refresh writes lastSeenAt of the presented session', async () => {
        storage.claimCookieRefresh.mockResolvedValue(true)
        await run()
        expect(storage.touchSession).toHaveBeenCalledWith('s1', USER_TOKEN)
        expect(storage.releaseCookieRefresh).not.toHaveBeenCalled()
    })

    it('no refresh due, no write: a request costs no more than before', async () => {
        storage.claimCookieRefresh.mockResolvedValue(false)
        await run()
        expect(storage.touchSession).not.toHaveBeenCalled()
    })

    it('a failed write gives the marker back, so the next request tries again', async () => {
        storage.claimCookieRefresh.mockResolvedValue(true)
        storage.touchSession.mockRejectedValue(new RedisDown('touch failed'))
        const context = await run()
        expect(storage.releaseCookieRefresh).toHaveBeenCalledWith('s1')
        expect(context.auth.getUserId()).toBe('7')
    })

    it('a sign-in records the address, the User-Agent (cut to 512) and how', async () => {
        storage.claimCookieRefresh.mockResolvedValue(false)
        const responseData = createResponseData()
        const context = createContext(
            {
                method: 'post',
                ip: '203.0.113.9',
                headers: new Map([['user-agent', 'U'.repeat(600)]]),
                cookies: new Map(),
            } as never,
            responseData,
        )
        await sessionHandler(context, undefined, undefined)

        const device = await context.auth.login('7', USER_TOKEN, {
            method: 'oauth',
            provider: 'gitlab',
        })

        expect(device).toEqual({
            publicId: expect.stringMatching(/^[\w-]{22}$/),
            ip: '203.0.113.9',
            userAgent: 'U'.repeat(512),
            method: 'oauth',
            provider: 'gitlab',
            signedInAt: expect.any(String),
        })
        const [session, token, publicId] = storage.createSignedInSession.mock.calls[0] ?? []
        expect(token).toBe(USER_TOKEN)
        expect(publicId).toBe(device?.publicId)
        expect(session.data.device).toEqual(device)
        expect(context.session.sessionInfo?.data.device).toEqual(device)
    })

    it('a renewal keeps how, where and when the user signed in, under a new public id', async () => {
        storage.claimCookieRefresh.mockResolvedValue(false)
        const context = await run()
        const device = await context.auth.login('7', 'rotatedToken0000001', {
            inherit: stored.data.device as never,
        })
        expect(device).toEqual({
            ...stored.data.device,
            publicId: expect.stringMatching(/^[\w-]{22}$/),
        })
        expect(device?.publicId).not.toBe(stored.data.device.publicId)
    })
})
