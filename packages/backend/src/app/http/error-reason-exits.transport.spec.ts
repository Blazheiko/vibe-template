import { request } from 'node:http'

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as SharedErrors from 'shared/errors'
import type { ErrorCode, ErrorReason } from 'shared/errors'
import type * as SharedMfa from 'shared/mfa'

import type { HttpContext, Middleware, UserConnection, WsContext } from '#vendor/types/types.js'
import { getFreePort } from '../../test-support/raw-http.js'

// feat-446: a `reason` outside the catalog never leaves the server. On a real uWebSockets.js
// server with the application's kernel (csrf_guard, can:, ws_can:), the same unknown reason
// from a controller, from a middleware and from a thrown error gives the same answer at every
// exit (HTTP sendResponse and sendErrorResponse, the WS dispatcher's reply and
// createWsErrorEnvelope): its status and `code`, no `reason`, one error log, never a 500.
// These are runtime-behaviour tests, so they run in `normal` mode; the last one runs in the
// suite's `strict` mode.

const { UNKNOWN } = vi.hoisted(() => ({
    // Put together at run time, like a reason passed in a variable or concatenated.
    UNKNOWN: ['retired', 'reason'].join('_'),
}))
const PORT = await getFreePort()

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
vi.mock('#config/csrf.js', async (importOriginal) => {
    const actual = await importOriginal<{ default: Record<string, unknown> }>()
    return { ...actual, default: { ...actual.default, enforce: true } }
})
vi.mock('#config/mfa.js', async (importOriginal) => {
    const actual = await importOriginal<{ default: Record<string, unknown> }>()
    return { ...actual, default: { ...actual.default, requiredForStaff: true } }
})
// The middlewares answer with a reason that is no longer in the catalog: the refusals a
// renamed constant would produce. The guard keeps the real catalog (isErrorReason).
vi.mock('shared/errors', async (importOriginal) => {
    const actual = await importOriginal<typeof SharedErrors>()
    return {
        ...actual,
        CsrfRejectReason: { ...actual.CsrfRejectReason, fetchSiteCrossSite: UNKNOWN },
    }
})
vi.mock('shared/mfa', async (importOriginal) => {
    const actual = await importOriginal<typeof SharedMfa>()
    return {
        ...actual,
        MFA_REASONS: { ...actual.MFA_REASONS, mfaRequired: UNKNOWN, mfaSessionRequired: UNKNOWN },
    }
})
vi.mock('#vendor/utils/session/session-handler.js', () => ({
    wsSessionHandler: vi.fn(async () => ({ kind: 'ok' })),
}))
vi.mock('#vendor/utils/session/ws-session-touch.js', () => ({
    touchSessionFromWs: vi.fn(async () => {}),
}))
// No shared (Redis) upgrade budget: the local one is enough here.
vi.mock('#config/ws-upgrade-throttle.js', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    wsUpgradeShared: { scope: 'upgrade', limit: 0, windowMs: 60_000 },
}))
vi.mock('#database/db.js', () => ({ db: {}, pool: {} }))
vi.mock('#database/redis.js', () => ({ default: {}, redisHealth: {}, withRedis: vi.fn() }))
vi.mock('#app/shared/user/user-role-service.js', () => ({
    userRoleService: { findRole: vi.fn(async () => 'admin') },
}))
// An admin without a factor: can: refuses with the staff MFA reason.
vi.mock('#app/shared/auth/mfa/mfa-account.js', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    loadMfaFactors: vi.fn(async () => ({ totp: undefined, passkeys: 0 })),
}))
vi.stubEnv('APP_KEY', 'a'.repeat(32))

const { default: logger } = await import('#vendor/utils/logger.js')
const { withErrorReasonMode, UnknownErrorReasonError, takeErrorReasonViolations } =
    await import('#vendor/utils/errors/error-reason-guard.js')
const { HttpError } = await import('#vendor/utils/network/errors/http-error.js')
const { forbidden } = await import('#app/shared/errors/errors.js')
const { mapControllerError, mapWsControllerError } =
    await import('#app/shared/errors/controller-error.js')
const { appMiddlewares } = await import('./kernel.js')
const server = await import('#vendor/start/server.js')
const { createWsRoutesByUrl, routesHandler } = await import('#vendor/start/router.js')
const { defineRawRoute } = await import('#vendor/routing/define-raw-route.js')
const { defineRawWsRoute } = await import('#vendor/routing/define-ws-route.js')
const wsHandlers = await import('#vendor/utils/network/ws-handlers.js')
const { wsMessageValidator } = await import('#vendor/validation/ws-message-validator.js')
const { default: appConfig } = await import('#config/app.js')

const unknownReason = UNKNOWN as ErrorReason

/** A thrown error that knows its answer, with the unknown reason. */
class RetiredReasonError extends HttpError {
    readonly statusCode = 403
    readonly code: ErrorCode = 'forbidden'
    constructor() {
        super('Access denied')
    }
    override reason(): ErrorReason {
        return unknownReason
    }
}

/** Stands in for session_web: a signed-in user 7. */
const testSession: Middleware = async (context: HttpContext, next) => {
    Object.assign(context, {
        auth: { check: () => true, getUserId: () => '7' },
        session: { sessionInfo: { data: { auth: undefined } } },
    })
    await next()
}

const httpRoutes = [
    defineRawRoute({
        url: 'reason/controller',
        method: 'get',
        middlewares: [],
        handler: (context: HttpContext) =>
            mapControllerError(context, forbidden('Access denied', unknownReason)),
    }),
    defineRawRoute({
        url: 'reason/can',
        method: 'get',
        middlewares: ['test_session', 'can:users.read'],
        handler: () => ({ status: 'ok' }),
    }),
    defineRawRoute({
        url: 'reason/csrf-controller',
        method: 'post',
        middlewares: [],
        handler: (context: HttpContext) => {
            context.responseData.status = 403
            return {
                status: 'error',
                code: 'csrf_invalid',
                message: 'Invalid CSRF token',
                reason: unknownReason,
            }
        },
    }),
    defineRawRoute({
        url: 'reason/csrf',
        method: 'post',
        middlewares: ['csrf_guard'],
        handler: () => ({ status: 'ok' }),
    }),
    defineRawRoute({
        url: 'reason/thrown',
        method: 'get',
        middlewares: [],
        handler: () => {
            throw new RetiredReasonError()
        },
    }),
]
const wsRoutes = [
    defineRawWsRoute({
        url: 'reason/controller',
        middlewares: [],
        validator: undefined,
        handler: (context: WsContext) =>
            mapWsControllerError(context, forbidden('Access denied', unknownReason)),
    }),
    defineRawWsRoute({
        url: 'reason/ws-can',
        middlewares: ['ws_can:users.read'],
        validator: undefined,
        handler: () => ({ status: 'ok' }),
    }),
    defineRawWsRoute({
        url: 'reason/thrown',
        middlewares: [],
        validator: undefined,
        handler: () => {
            throw new RetiredReasonError()
        },
    }),
]

interface HttpAnswer {
    status: number
    body: unknown
}

const call = (method: 'GET' | 'POST', path: string, headers: Record<string, string> = {}) =>
    new Promise<HttpAnswer>((resolve, reject) => {
        const body = method === 'POST' ? '{}' : ''
        const req = request(
            {
                host: '127.0.0.1',
                port: PORT,
                path,
                method,
                headers: {
                    ...headers,
                    ...(method === 'POST'
                        ? {
                              'content-type': 'application/json',
                              'content-length': Buffer.byteLength(body),
                          }
                        : {}),
                },
            },
            (res) => {
                let data = ''
                res.on('data', (chunk: Buffer) => (data += chunk.toString()))
                res.on('end', () => {
                    resolve({ status: res.statusCode ?? 0, body: JSON.parse(data) as unknown })
                })
            },
        )
        req.on('error', reject)
        req.end(body)
    })

interface WsReply {
    event: string
    timestamp: number
    status: string
    data: unknown
    error: unknown
}

let socket: WebSocket
const replies: WsReply[] = []
let sent = 0

const ask = async (event: string): Promise<WsReply> => {
    sent += 1
    const timestamp = sent
    socket.send(JSON.stringify({ event, payload: null, timestamp }))
    for (let waited = 0; waited < 3000; waited += 10) {
        const reply = replies.find((r) => r.event === event && r.timestamp === timestamp)
        if (reply !== undefined) return reply
        await new Promise((resolve) => setTimeout(resolve, 10))
    }
    throw new Error(`no reply to ${event}: ${JSON.stringify(replies)}`)
}

const LOG_MESSAGE = 'Error reason outside the catalog removed from the response'
const errorLog = vi.spyOn(logger, 'error')
const guardLogs = () => errorLog.mock.calls.filter((args) => args[1] === LOG_MESSAGE)

beforeAll(async () => {
    wsHandlers.registerWsMessageValidator(wsMessageValidator)
    wsHandlers.registerWsAppHooks({
        onUpgrade: () =>
            Promise.resolve({ kind: 'ok' as const, sessionId: 's', userId: '7', userToken: 'u' }),
        // An admin connection whose session never proved the staff factor.
        onConnected: (_ws, userData: UserConnection) => {
            userData.role = 'admin'
            return Promise.resolve()
        },
        onDisconnected: () => Promise.resolve(),
    })
    await server.initServer({
        httpRoutes: routesHandler(httpRoutes),
        wsRoutesByUrl: createWsRoutesByUrl(routesHandler(wsRoutes)),
        sourceHttpRoutes: httpRoutes,
        sourceWsRoutes: wsRoutes,
        middlewares: {
            http: { ...appMiddlewares.http, test_session: testSession },
            ws: appMiddlewares.ws,
        },
    })
    const token = 'a'.repeat(appConfig.accessTokenLength)
    socket = new WebSocket(`ws://127.0.0.1:${String(PORT)}/api/websocket`, [token])
    socket.addEventListener('message', (message) => {
        replies.push(JSON.parse(String(message.data)) as WsReply)
    })
    await new Promise<void>((resolve, reject) => {
        socket.addEventListener('open', () => {
            resolve()
        })
        socket.addEventListener('error', () => {
            reject(new Error('websocket failed to open'))
        })
    })
})

afterAll(async () => {
    socket.close()
    await server.stopServer('test')
})

beforeEach(() => {
    errorLog.mockClear()
})

const FORBIDDEN = { status: 'error', code: 'forbidden', message: 'Access denied' }

describe('HTTP exits (normal mode)', () => {
    it('controller and can: with the same unknown reason: the same 403 forbidden without reason', async () => {
        await withErrorReasonMode('normal', async () => {
            const controller = await call('GET', '/api/reason/controller')
            const middleware = await call('GET', '/api/reason/can')

            expect(controller).toEqual({ status: 403, body: FORBIDDEN })
            expect(middleware).toEqual(controller)
            expect(guardLogs().map(([fields]) => fields)).toEqual([
                {
                    route: 'api/reason/controller',
                    transport: 'http',
                    code: 'forbidden',
                    reason: UNKNOWN,
                },
                { route: 'api/reason/can', transport: 'http', code: 'forbidden', reason: UNKNOWN },
            ])
        })
    })

    it('controller and csrf_guard with the same unknown reason: the same 403 csrf_invalid without reason', async () => {
        await withErrorReasonMode('normal', async () => {
            const controller = await call('POST', '/api/reason/csrf-controller')
            const middleware = await call('POST', '/api/reason/csrf', {
                'sec-fetch-site': 'cross-site',
            })

            const expected = {
                status: 'error',
                code: 'csrf_invalid',
                message: 'Invalid CSRF token',
            }
            expect(controller).toEqual({ status: 403, body: expected })
            expect(middleware).toEqual(controller)
            expect(guardLogs()).toHaveLength(2)
        })
    })

    it('a thrown error (sendErrorResponse): its status and code, no reason, one log', async () => {
        await withErrorReasonMode('normal', async () => {
            expect(await call('GET', '/api/reason/thrown')).toEqual({
                status: 403,
                body: FORBIDDEN,
            })
            expect(guardLogs().map(([fields]) => fields)).toEqual([
                {
                    route: 'api/reason/thrown',
                    transport: 'http',
                    code: 'forbidden',
                    reason: UNKNOWN,
                },
            ])
        })
    })
})

describe('WS exits (normal mode)', () => {
    it('controller and ws_can: with the same unknown reason: the same 403 forbidden without reason', async () => {
        await withErrorReasonMode('normal', async () => {
            const controller = await ask('api/reason/controller')
            const middleware = await ask('api/reason/ws-can')

            expect(controller).toMatchObject({ status: '403', data: FORBIDDEN, error: null })
            expect(middleware).toMatchObject({ status: '403', data: FORBIDDEN, error: null })
            expect(guardLogs().map(([fields]) => fields)).toEqual([
                {
                    route: 'api/reason/controller',
                    transport: 'ws',
                    code: 'forbidden',
                    reason: UNKNOWN,
                },
                { route: 'api/reason/ws-can', transport: 'ws', code: 'forbidden', reason: UNKNOWN },
            ])
        })
    })

    it('a thrown error (createWsErrorEnvelope): the envelope keeps its code, no reason, one log', async () => {
        await withErrorReasonMode('normal', async () => {
            const reply = await ask('api/reason/thrown')

            expect(reply).toMatchObject({
                status: 'error',
                data: null,
                error: { code: 'forbidden', message: 'Access denied' },
            })
            expect(reply.error).not.toHaveProperty('reason')
            expect(guardLogs().map(([fields]) => fields)).toEqual([
                { route: 'api/reason/thrown', transport: 'ws', code: 'forbidden', reason: UNKNOWN },
            ])
        })
    })
})

/** The UnknownErrorReasonError messages the guard logged since the last errorLog.mockClear(). */
const strictFailures = (): string[] =>
    errorLog.mock.calls
        .map(([fields]) => (fields as { err?: unknown }).err)
        .filter((err): err is Error => err instanceof UnknownErrorReasonError)
        .map((err) => err.message)

const INTERNAL = { status: 'error', code: 'internal_error', message: 'Internal Server Error' }

// The suite's own mode: the exit answers a 500 / internal_error (the request never hangs), logs
// the exception naming route and code, and records the violation, which the setup would turn into
// a failure of the test; each test takes it here.
describe('strict mode (the test suite)', () => {
    it('HTTP sendResponse: 500, the exception names route and code', async () => {
        expect(await call('GET', '/api/reason/controller')).toEqual({ status: 500, body: INTERNAL })
        const message =
            'Unknown error reason on http route api/reason/controller with code forbidden'
        expect(strictFailures()).toEqual([message])
        expect(takeErrorReasonViolations()).toEqual([message])
    })

    it('HTTP sendErrorResponse (a thrown error): 500, the exception names route and code', async () => {
        expect(await call('GET', '/api/reason/thrown')).toEqual({ status: 500, body: INTERNAL })
        const message = 'Unknown error reason on http route api/reason/thrown with code forbidden'
        expect(strictFailures()).toEqual([message])
        expect(takeErrorReasonViolations()).toEqual([message])
    })

    it('WS dispatcher (a controller error in data): internal_error, the exception names route and code', async () => {
        const reply = await ask('api/reason/controller')
        expect(reply).toMatchObject({
            status: 'error',
            data: null,
            error: { code: 'internal_error', message: 'Internal server error' },
        })
        const message = 'Unknown error reason on ws route api/reason/controller with code forbidden'
        expect(strictFailures()).toEqual([message])
        expect(takeErrorReasonViolations()).toEqual([message])
    })

    it('WS createWsErrorEnvelope (a thrown error): internal_error, the exception names route and code', async () => {
        const reply = await ask('api/reason/thrown')
        expect(reply).toMatchObject({
            status: 'error',
            data: null,
            error: { code: 'internal_error', message: 'Internal server error' },
        })
        const message = 'Unknown error reason on ws route api/reason/thrown with code forbidden'
        expect(strictFailures()).toEqual([message])
        expect(takeErrorReasonViolations()).toEqual([message])
    })
})
