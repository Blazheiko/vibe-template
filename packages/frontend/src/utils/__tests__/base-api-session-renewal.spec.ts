import { beforeEach, describe, expect, it, vi } from 'vitest'

// feat-233 (Р9): a request that renews the session (password change, "end all other sessions")
// replaces the session other requests of the page were sent from. Their 401 is stale: it must
// not sign the user out, whichever answer comes first. A read is sent once more from the renewed
// session; a change is not.

const emitMock = vi.hoisted(() => vi.fn())
const OLD = 'a'.repeat(43)
const NEW = 'b'.repeat(43)

vi.mock('@/composables/useWebSocketConnection', () => ({
    useWebSocketConnection: () => ({ websocketApi: vi.fn() }),
}))
vi.mock('../event-bus', () => ({ useEventBus: () => ({ emit: emitMock }) }))

const json = (payload: unknown, status = 200): Response =>
    new Response(JSON.stringify(payload), {
        status,
        headers: { 'Content-Type': 'application/json' },
    })
const unauthorized = (): Response =>
    json({ status: 'error', code: 'unauthorized', message: 'Unauthorized' }, 401)
const renewed = (): Response =>
    json({ status: 'success', sessionRenewed: true, csrfToken: NEW, wsUrl: 'ws', wsToken: 't' })
const notRenewed = (): Response => json({ status: 'success', sessionRenewed: false })

interface Deferred {
    promise: Promise<Response>
    resolve: (response: Response) => void
}
const deferred = (): Deferred => {
    let resolve: (response: Response) => void = () => undefined
    const promise = new Promise<Response>((r) => {
        resolve = r
    })
    return { promise, resolve }
}

/** fetch double: each path answers from its own queue, in order. */
const createServer = (routes: Record<string, (Response | Deferred)[]>) => {
    const queues: Partial<Record<string, (Response | Deferred)[]>> = Object.fromEntries(
        Object.entries(routes).map(([path, list]) => [path, [...list]]),
    )
    const fetchMock = vi.fn((url: string, init?: RequestInit): Promise<Response> => {
        const path = Object.keys(queues).find((key) => url.endsWith(key))
        const reply = path === undefined ? undefined : queues[path]?.shift()
        if (reply === undefined) return Promise.resolve(json({ status: 'success' }))
        if (reply instanceof Response) return Promise.resolve(reply)
        // Like fetch: an aborted signal (a timeout included) rejects the request.
        const signal = init?.signal
        if (signal === undefined || signal === null) return reply.promise
        return new Promise<Response>((resolve, reject) => {
            const onAbort = (): void => {
                reject(new DOMException('aborted', 'AbortError'))
            }
            if (signal.aborted) onAbort()
            signal.addEventListener('abort', onAbort, { once: true })
            void reply.promise.then(resolve)
        })
    })
    globalThis.fetch = fetchMock as unknown as typeof fetch
    return fetchMock
}

const loadApi = async () => {
    const csrf = await import('../csrf-token')
    csrf.confirmCsrfToken(OLD, '1')
    const module = await import('../base-api')
    module.setRefreshTimeout(50)
    module.setReloadHandler(vi.fn())
    module.setCurrentUserIdProvider(() => '1')
    return { api: module.default, csrf, module }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))
const RENEW = '/api/account/sessions/revoke-others'

describe('a stale 401 during a session renewal (feat-233, Р9)', () => {
    beforeEach(() => {
        vi.resetModules()
        vi.clearAllMocks()
        vi.spyOn(console, 'error').mockImplementation(() => undefined)
    })

    it('renewal answers first, then the 401 of the old session: the user stays signed in', async () => {
        const stale = deferred()
        createServer({ [RENEW]: [renewed()], '/api/account/profile': [stale] })
        const { api, csrf } = await loadApi()

        const read = api.http('PATCH', '/api/account/profile', { name: 'x' })
        const renewal = await api.http('POST', RENEW, {}, { renewsSession: true })
        expect(renewal.error).toBeNull()
        expect(csrf.getCsrfToken()).toBe(NEW)
        stale.resolve(unauthorized())

        const result = await read
        expect(result.error?.clientCode).toBe('session_renewed')
        expect(emitMock).not.toHaveBeenCalledWith('unauthorized')
    })

    it('the 401 answers first: it waits for the renewal, then it is stale', async () => {
        const renewal = deferred()
        createServer({ [RENEW]: [renewal], '/api/account/profile': [unauthorized()] })
        const { api } = await loadApi()

        const renewing = api.http('POST', RENEW, {}, { renewsSession: true })
        await flush()
        const change = api.http('PATCH', '/api/account/profile', { name: 'x' })
        await flush()
        expect(emitMock).not.toHaveBeenCalledWith('unauthorized')
        renewal.resolve(renewed())
        await renewing

        expect((await change).error?.clientCode).toBe('session_renewed')
        expect(emitMock).not.toHaveBeenCalledWith('unauthorized')
    })

    it('the renewal fails (sessionRenewed: false): the waiting 401 signs the user out', async () => {
        const renewal = deferred()
        createServer({ [RENEW]: [renewal], '/api/account/profile': [unauthorized()] })
        const { api } = await loadApi()

        const renewing = api.http('POST', RENEW, {}, { renewsSession: true })
        await flush()
        const change = api.http('PATCH', '/api/account/profile', { name: 'x' })
        await flush()
        renewal.resolve(notRenewed())
        await renewing

        const result = await change
        expect(result.error?.clientCode).toBeUndefined()
        expect(emitMock).toHaveBeenCalledWith('unauthorized')
    })

    it.each([
        ['a network error', () => Promise.reject(new Error('offline'))],
        ['its own 401', () => Promise.resolve(unauthorized())],
    ])('the renewal fails with %s: the waiting 401 signs the user out', async (_, fail) => {
        let rejectRenewal: () => void = () => undefined
        const fetchMock = vi.fn((url: string) => {
            if (url.endsWith(RENEW)) {
                return new Promise<Response>((resolve, reject) => {
                    rejectRenewal = () => {
                        fail().then(resolve, reject)
                    }
                })
            }
            return Promise.resolve(unauthorized())
        })
        globalThis.fetch = fetchMock as unknown as typeof fetch
        const { api } = await loadApi()

        const renewing = api.http('POST', RENEW, {}, { renewsSession: true })
        await flush()
        const change = api.http('PATCH', '/api/account/profile', { name: 'x' })
        await flush()
        rejectRenewal()
        await renewing

        expect((await change).error?.clientCode).toBeUndefined()
        expect(emitMock).toHaveBeenCalledWith('unauthorized')
    })

    it('a 401 of a request sent from the renewed session is a real one', async () => {
        createServer({ [RENEW]: [renewed()], '/api/account/profile': [unauthorized()] })
        const { api } = await loadApi()
        await api.http('POST', RENEW, {}, { renewsSession: true })

        const result = await api.http('PATCH', '/api/account/profile', { name: 'x' })
        expect(result.error?.clientCode).toBeUndefined()
        expect(emitMock).toHaveBeenCalledWith('unauthorized')
    })

    it('a stale GET is sent once more from the renewed session, exactly once', async () => {
        const stale = deferred()
        const fetchMock = createServer({
            [RENEW]: [renewed()],
            '/api/account/sessions': [stale, unauthorized()],
        })
        const { api } = await loadApi()

        const read = api.http('GET', '/api/account/sessions')
        await api.http('POST', RENEW, {}, { renewsSession: true })
        stale.resolve(unauthorized())
        const result = await read

        const reads = fetchMock.mock.calls.filter(([url]) => url.endsWith('/api/account/sessions'))
        expect(reads).toHaveLength(2)
        // The repeated read was refused too, by a session that is current: a real 401.
        expect(result.error?.clientCode).toBeUndefined()
        expect(emitMock).toHaveBeenCalledWith('unauthorized')
    })

    it('a stale GET answered on its repeat gives its data', async () => {
        const stale = deferred()
        createServer({
            [RENEW]: [renewed()],
            '/api/account/sessions': [stale, json({ status: 'success', others: [] })],
        })
        const { api } = await loadApi()

        const read = api.http('GET', '/api/account/sessions')
        await api.http('POST', RENEW, {}, { renewsSession: true })
        stale.resolve(unauthorized())

        const result = await read
        expect(result.error).toBeNull()
        expect(result.data).toEqual({ status: 'success', others: [] })
        expect(emitMock).not.toHaveBeenCalledWith('unauthorized')
    })

    it('a stale POST is not repeated', async () => {
        const stale = deferred()
        const fetchMock = createServer({ [RENEW]: [renewed()], '/api/account/sessions/x': [stale] })
        const { api } = await loadApi()

        const change = api.http('DELETE', '/api/account/sessions/x')
        await api.http('POST', RENEW, {}, { renewsSession: true })
        stale.resolve(unauthorized())

        expect((await change).error?.clientCode).toBe('session_renewed')
        expect(
            fetchMock.mock.calls.filter(([url]) => url.endsWith('/api/account/sessions/x')),
        ).toHaveLength(1)
    })

    it('the same race with a password change', async () => {
        const stale = deferred()
        createServer({
            '/api/auth/change-password': [renewed()],
            '/api/account/profile': [stale],
        })
        const { api } = await loadApi()

        const change = api.http('PATCH', '/api/account/profile', { name: 'x' })
        await api.http(
            'POST',
            '/api/auth/change-password',
            { newPassword: 'p' },
            { renewsSession: true },
        )
        stale.resolve(unauthorized())

        expect((await change).error?.clientCode).toBe('session_renewed')
        expect(emitMock).not.toHaveBeenCalledWith('unauthorized')
    })
})

// feat-234 (review of feat-233): a change sent from the old session meets csrf_guard once its
// record is gone and gets 403 token_mismatch. Its CSRF recovery reads main/init; read before the
// renewal answers, init sees the anonymous session and signs the user out.
describe('a 403 token_mismatch during a session renewal (feat-234)', () => {
    const tokenMismatch = (): Response =>
        json(
            { status: 'error', code: 'csrf_invalid', message: 'Invalid', reason: 'token_mismatch' },
            403,
        )
    const anonymousInit = (): Response =>
        json({ status: 'error', code: 'unauthorized', message: 'No session', csrfToken: ANON }, 401)
    const ANON = 'c'.repeat(43)

    beforeEach(() => {
        vi.resetModules()
        vi.clearAllMocks()
        vi.spyOn(console, 'error').mockImplementation(() => undefined)
    })

    /** init answers what the cookie holds when it is read: anonymous until the renewal lands. */
    const server = (renewalReply: () => Response) => {
        const renewal = deferred()
        let landed = false
        const calls: { url: string; token: string | undefined }[] = []
        const fetchMock = vi.fn((url: string, init?: RequestInit): Promise<Response> => {
            const headers = init?.headers as Record<string, string> | undefined
            calls.push({ url, token: headers?.['X-CSRF-Token'] })
            if (url.endsWith(RENEW)) return renewal.promise
            if (url.endsWith('/api/main/init')) {
                return Promise.resolve(
                    landed
                        ? json({ status: 'ok', user: { id: '1' }, csrfToken: NEW })
                        : anonymousInit(),
                )
            }
            const sent = calls[calls.length - 1]?.token
            return Promise.resolve(sent === NEW ? json({ status: 'success' }) : tokenMismatch())
        })
        globalThis.fetch = fetchMock as unknown as typeof fetch
        const answer = () => {
            const reply = renewalReply()
            landed = reply.status === 200 && reply.headers.get('x-renewed') === '1'
            renewal.resolve(reply)
        }
        return { calls, answer }
    }

    it('the renewal succeeds: the change waits for it and goes out once more from the new session', async () => {
        const { calls, answer } = server(() => {
            const reply = renewed()
            reply.headers.set('x-renewed', '1')
            return reply
        })
        const { api } = await loadApi()

        const renewing = api.http('POST', RENEW, {}, { renewsSession: true })
        await flush()
        const change = api.http('PATCH', '/api/account/profile', { name: 'x' })
        await flush()
        await flush()
        // Nothing asked main/init while the renewal was in flight.
        expect(calls.filter((c) => c.url.endsWith('/api/main/init'))).toHaveLength(0)
        answer()
        await renewing

        const result = await change
        expect(result.error).toBeNull()
        const patches = calls.filter((c) => c.url.endsWith('/api/account/profile'))
        expect(patches.map((c) => c.token)).toEqual([OLD, NEW])
        expect(emitMock).not.toHaveBeenCalledWith('unauthorized')
    })

    it('the renewal fails: the change signs the user out as before', async () => {
        const { answer } = server(() => notRenewed())
        const { api } = await loadApi()

        const renewing = api.http('POST', RENEW, {}, { renewsSession: true })
        await flush()
        const change = api.http('PATCH', '/api/account/profile', { name: 'x' })
        await flush()
        answer()
        await renewing

        await change
        expect(emitMock).toHaveBeenCalledWith('unauthorized')
    })
})

// feat-308: main/init answers a dead session cookie with a new anonymous cookie (the session
// bootstrap). Read while a sign-out or a renewal replaces the session, that cookie could land
// over the new one; the page keeps the two apart.
describe('main/init and a session replacement of this page (feat-308)', () => {
    const LOGOUT = '/api/auth/logout'
    const INIT = '/api/main/init'
    const signedInInit = (): Response =>
        json({ status: 'success', csrfToken: OLD, user: { id: '1' } })
    const anonymousAfterLogout = (): Response => json({ status: 'success', csrfToken: NEW })

    beforeEach(() => {
        vi.resetModules()
        vi.clearAllMocks()
        vi.spyOn(console, 'error').mockImplementation(() => undefined)
    })

    const callsTo = (fetchMock: ReturnType<typeof createServer>, path: string): number =>
        fetchMock.mock.calls.filter(([url]) => url.endsWith(path)).length

    it('main/init asked during a sign-out waits for its answer', async () => {
        const logout = deferred()
        const fetchMock = createServer({ [LOGOUT]: [logout], [INIT]: [unauthorized()] })
        const { api } = await loadApi()

        const signingOut = api.http('POST', LOGOUT, {}, { sessionAfter: 'anonymous' })
        await flush()
        const init = api.http('GET', INIT)
        await flush()
        expect(callsTo(fetchMock, INIT)).toBe(0)

        logout.resolve(anonymousAfterLogout())
        await signingOut
        await init
        expect(callsTo(fetchMock, INIT)).toBe(1)
    })

    it('a sign-out waits for a main/init already in flight', async () => {
        const init = deferred()
        const fetchMock = createServer({ [INIT]: [init], [LOGOUT]: [anonymousAfterLogout()] })
        const { api } = await loadApi()

        const reading = api.http('GET', INIT)
        await flush()
        const signingOut = api.http('POST', LOGOUT, {}, { sessionAfter: 'anonymous' })
        await flush()
        expect(callsTo(fetchMock, LOGOUT)).toBe(0)

        init.resolve(signedInInit())
        await reading
        await signingOut
        expect(callsTo(fetchMock, LOGOUT)).toBe(1)
    })

    it('a session refresh asked during a password change waits for its answer', async () => {
        const renewal = deferred()
        const fetchMock = createServer({
            '/api/auth/change-password': [renewal],
            [INIT]: [json({ status: 'success', csrfToken: NEW, user: { id: '1' } })],
        })
        const { api, csrf } = await loadApi()

        const changing = api.http('POST', '/api/auth/change-password', {}, { renewsSession: true })
        await flush()
        csrf.setSessionState('diverged')
        const change = api.http('PATCH', '/api/account/profile', { name: 'x' })
        await flush()
        expect(callsTo(fetchMock, INIT)).toBe(0)

        renewal.resolve(renewed())
        await changing
        await change
        expect(callsTo(fetchMock, INIT)).toBe(1)
    })

    // Review of PR #969.
    it('a sign-out asked in the same tick as main/init still waits for it', async () => {
        const init = deferred()
        const fetchMock = createServer({ [INIT]: [init], [LOGOUT]: [anonymousAfterLogout()] })
        const { api } = await loadApi()

        const reading = api.http('GET', INIT)
        const signingOut = api.http('POST', LOGOUT, {}, { sessionAfter: 'anonymous' })
        await flush()
        await flush()
        expect(callsTo(fetchMock, LOGOUT)).toBe(0)

        init.resolve(signedInInit())
        await reading
        await signingOut
        expect(callsTo(fetchMock, LOGOUT)).toBe(1)
    })

    it('a main/init released by one sign-out is not overtaken by the next one', async () => {
        const first = deferred()
        const init = deferred()
        const fetchMock = createServer({
            [LOGOUT]: [first, anonymousAfterLogout()],
            [INIT]: [init],
        })
        const { api } = await loadApi()

        const signingOut = api.http('POST', LOGOUT, {}, { sessionAfter: 'anonymous' })
        await flush()
        const reading = api.http('GET', INIT)
        await flush()
        let second: Promise<unknown> = Promise.resolve()
        void signingOut.then(() => {
            second = api.http('POST', LOGOUT, {}, { sessionAfter: 'anonymous' })
        })
        first.resolve(anonymousAfterLogout())
        await signingOut
        await flush()
        await flush()

        // Either order is fine, never both in flight: one of them is still waiting.
        const inits = callsTo(fetchMock, INIT)
        const logouts = callsTo(fetchMock, LOGOUT)
        expect(inits === 1 && logouts === 2).toBe(false)
        init.resolve(anonymousAfterLogout())
        await reading
        await second
    })

    // Review of PR #970: a replacement always settles (its own timeout), so main/init waits for
    // it fully: never sent while it is still out, past the refresh limit or not.
    it('a refresh waits for a slow replacement past the refresh limit, then goes out', async () => {
        const renewal = deferred()
        const fetchMock = createServer({
            '/api/auth/change-password': [renewal],
            [INIT]: [json({ status: 'success', csrfToken: NEW, user: { id: '1' } })],
        })
        const { api, csrf, module } = await loadApi()
        module.setReplacementTimeout(5000)

        const changing = api.http('POST', '/api/auth/change-password', {}, { renewsSession: true })
        await flush()
        csrf.setSessionState('diverged')
        const change = api.http('PATCH', '/api/account/profile', { name: 'x' })
        await new Promise((resolve) => setTimeout(resolve, 150))
        expect(callsTo(fetchMock, INIT)).toBe(0)

        renewal.resolve(renewed())
        await changing
        expect((await change).error).toBeNull()
        expect(callsTo(fetchMock, INIT)).toBe(1)
    })

    it('a hanging replacement times out by itself, and main/init goes out after it', async () => {
        const fetchMock = createServer({
            '/api/auth/change-password': [deferred()],
            [INIT]: [json({ status: 'success', csrfToken: OLD, user: { id: '1' } })],
        })
        const { api, csrf, module } = await loadApi()
        module.setReplacementTimeout(50)

        const changing = api.http('POST', '/api/auth/change-password', {}, { renewsSession: true })
        await flush()
        csrf.setSessionState('diverged')
        const change = api.http('PATCH', '/api/account/profile', { name: 'x' })

        expect((await changing).error).not.toBeNull()
        expect((await change).error).toBeNull()
        expect(callsTo(fetchMock, INIT)).toBe(1)
    })

    it('main/init with an already aborted signal is not sent during a replacement', async () => {
        const renewal = deferred()
        const fetchMock = createServer({ '/api/auth/change-password': [renewal] })
        const { api } = await loadApi()
        const controller = new AbortController()
        controller.abort()

        const changing = api.http('POST', '/api/auth/change-password', {}, { renewsSession: true })
        await flush()
        const result = await api.http('GET', INIT, {}, { signal: controller.signal })

        expect(result.error?.message).toBe('Request aborted')
        expect(callsTo(fetchMock, INIT)).toBe(0)
        renewal.resolve(renewed())
        await changing
    })

    it('a sign-out with an already aborted signal is never sent', async () => {
        const init = deferred()
        const fetchMock = createServer({ [INIT]: [init] })
        const { api } = await loadApi()
        const controller = new AbortController()
        controller.abort()

        void api.http('GET', INIT)
        await flush()
        const result = await api.http(
            'POST',
            LOGOUT,
            {},
            { sessionAfter: 'anonymous', signal: controller.signal },
        )

        expect(result.error?.message).toBe('Request aborted')
        expect(callsTo(fetchMock, LOGOUT)).toBe(0)
        init.resolve(signedInInit())
    })

    it('a sign-out waits for a hanging main/init only until the init times out', async () => {
        const fetchMock = createServer({ [INIT]: [deferred()], [LOGOUT]: [anonymousAfterLogout()] })
        const { api } = await loadApi()

        void api.http('GET', INIT)
        await flush()
        const result = await api.http('POST', LOGOUT, {}, { sessionAfter: 'anonymous' })

        expect(result.error).toBeNull()
        expect(callsTo(fetchMock, LOGOUT)).toBe(1)
    })

    it('a sign-out aborted while it waits for main/init is never sent', async () => {
        const init = deferred()
        const fetchMock = createServer({ [INIT]: [init], [LOGOUT]: [anonymousAfterLogout()] })
        const { api } = await loadApi()
        const controller = new AbortController()

        void api.http('GET', INIT)
        await flush()
        const signingOut = api.http(
            'POST',
            LOGOUT,
            {},
            { sessionAfter: 'anonymous', signal: controller.signal },
        )
        await flush()
        controller.abort()
        const result = await signingOut

        expect(result.error?.message).toBe('Request aborted')
        expect(callsTo(fetchMock, LOGOUT)).toBe(0)
        init.resolve(signedInInit())
    })

    it('a password change waiting for main/init does not hold up the 401 of another request', async () => {
        const init = deferred()
        createServer({
            [INIT]: [init],
            '/api/auth/change-password': [renewed()],
            '/api/account/profile': [unauthorized()],
        })
        const { api } = await loadApi()

        void api.http('GET', INIT)
        await flush()
        const changing = api.http('POST', '/api/auth/change-password', {}, { renewsSession: true })
        await flush()
        await api.http('PATCH', '/api/account/profile', { name: 'x' })

        // The change has not been sent: its session is the one that answered 401.
        expect(emitMock).toHaveBeenCalledWith('unauthorized')
        init.resolve(signedInInit())
        await changing
    })

    it('main/init asked during a sign-in waits for its answer', async () => {
        const signIn = deferred()
        const fetchMock = createServer({
            '/api/auth/passkey/verify': [signIn],
            [INIT]: [signedInInit()],
        })
        const { api } = await loadApi()

        const signingIn = api.http(
            'POST',
            '/api/auth/passkey/verify',
            {},
            { csrfRecovery: 'public', signsIn: true },
        )
        await flush()
        const init = api.http('GET', INIT)
        await flush()
        expect(callsTo(fetchMock, INIT)).toBe(0)

        signIn.resolve(json({ status: 'success', csrfToken: NEW, user: { id: '1' } }))
        await signingIn
        await init
        expect(callsTo(fetchMock, INIT)).toBe(1)
    })

    it('a sign-out sent during a password change: its 401 is stale once the renewal answers', async () => {
        const renewal = deferred()
        createServer({
            '/api/auth/change-password': [renewal],
            [LOGOUT]: [unauthorized()],
        })
        const { api } = await loadApi()

        const changing = api.http('POST', '/api/auth/change-password', {}, { renewsSession: true })
        await flush()
        const signingOut = api.http('POST', LOGOUT, {}, { sessionAfter: 'anonymous' })
        await flush()
        renewal.resolve(renewed())
        await changing

        expect((await signingOut).error?.clientCode).toBe('session_renewed')
        expect(emitMock).not.toHaveBeenCalledWith('unauthorized')
    })
})
