import { describe, expect, it, vi } from 'vitest'

import type {
    HttpContext,
    Middleware,
    UserConnection,
    WsResponseData,
} from '#vendor/types/types.js'

// The middleware maps reach the executor only through initServer (docs/plan/backend-app-vendor-split.md,
// principle 3): both transports go through the handlers initServer registered. An HTTP request goes
// through the route's handler to a route with auth_guard and can:users.read (401 without a user,
// 403 without the permission, 200 with it), and a WS message through the `message` handler of the
// WebSocket behaviour to a route with ws_can:users.read (refused without it, answered with it).
// Without the maps, both fail: the executor throws `No middleware <name>` instead of running a guard.

type Handler = (res: unknown, req: unknown) => unknown
const handlers = new Map<string, Handler>()
const fakeApp = {
    ws: vi.fn(),
    listen: vi.fn((_h: string, _p: number, cb: (token: unknown) => void) => {
        cb({})
    }),
    ...Object.fromEntries(
        ['get', 'post', 'put', 'patch', 'del', 'any', 'options'].map((method) => [
            method,
            vi.fn((path: string, handler: Handler) => {
                handlers.set(`${method} ${path}`, handler)
            }),
        ]),
    ),
}
vi.mock('uWebSockets.js', () => ({ App: () => fakeApp, us_listen_socket_close: vi.fn() }))
vi.mock('#vendor/utils/network/get-ip.js', () => ({ default: () => '127.0.0.1' }))
vi.mock('#vendor/start/static-server.js', () => ({
    cacheStaticSource: vi.fn().mockResolvedValue(null),
    staticHandler: vi.fn(),
    staticCacheHandler: vi.fn(),
}))
vi.mock('#vendor/utils/rate-limit/ws-rate-limit.js', () => ({
    default: () => ({ allowed: true }),
    createWsRateLimitErrorResponse: vi.fn(),
}))
// The session of a WS message is read from Redis before dispatch: here it is current.
vi.mock('#vendor/utils/session/session-handler.js', () => ({
    wsSessionHandler: vi.fn(async () => ({ kind: 'ok' })),
}))
vi.mock('#vendor/utils/session/ws-session-touch.js', () => ({
    touchSessionFromWs: vi.fn(async () => {}),
}))
vi.mock('#database/db.js', () => ({ db: {}, pool: {} }))
vi.mock('#database/redis.js', () => ({ default: {}, redisHealth: {}, withRedis: vi.fn() }))
const findRole = vi.fn()
vi.mock('#app/shared/user/user-role-service.js', () => ({ userRoleService: { findRole } }))
// MFA_REQUIRED_FOR_STAFF is on by default: every staff fixture has a TOTP factor and a session
// that proved it a moment ago.
vi.mock('#app/shared/auth/mfa/mfa-account.js', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    loadMfaFactors: vi.fn(async () => ({ totp: { id: 1n }, passkeys: 0 })),
}))
vi.stubEnv('APP_KEY', 'a'.repeat(32))

const staffAuth = () => {
    const at = new Date().toISOString()
    return {
        v: 1,
        amr: ['pwd', 'otp'],
        aal: 2,
        authenticatedAt: at,
        verified: { pwd: at, otp: at },
    }
}

const { appMiddlewares } = await import('./kernel.js')
const { initServer } = await import('#vendor/start/server.js')
const { createWsRoutesByUrl, routesHandler } = await import('#vendor/start/router.js')
const { defineRawRoute } = await import('#vendor/routing/define-raw-route.js')
const { defineRawWsRoute } = await import('#vendor/routing/define-ws-route.js')
const { registerWsMessageValidator } = await import('#vendor/utils/network/ws-handlers.js')
const { wsMessageValidator } = await import('#vendor/validation/ws-message-validator.js')

// As src/app/start/index.ts does before the server starts.
registerWsMessageValidator(wsMessageValidator)

/** Stands in for session_web: the user of the `x-test-user` header, with a staff session. */
const testSession: Middleware = async (context: HttpContext, next) => {
    const userId = context.httpData.headers.get('x-test-user') ?? null
    Object.assign(context, {
        auth: { check: () => userId !== null, getUserId: () => userId },
        session: { sessionInfo: { data: { auth: staffAuth() } } },
    })
    await next()
}

const httpHandler = vi.fn(() => ({ status: 'ok' }))
const wsHandler = vi.fn(() => ({ status: 'ok' }))
const httpRoutes = [
    defineRawRoute({
        url: 'probe',
        method: 'get',
        middlewares: ['test_session', 'auth_guard', 'can:users.read'],
        handler: httpHandler,
    }),
]
const wsRoutes = [
    defineRawWsRoute({
        url: 'probe',
        middlewares: ['ws_can:users.read'],
        validator: undefined,
        handler: wsHandler,
    }),
]

await initServer({
    httpRoutes: routesHandler(httpRoutes),
    wsRoutesByUrl: createWsRoutesByUrl(routesHandler(wsRoutes)),
    sourceHttpRoutes: httpRoutes,
    sourceWsRoutes: wsRoutes,
    // The application's kernel, plus the stand-in for the session.
    middlewares: {
        http: { ...appMiddlewares.http, test_session: testSession },
        ws: appMiddlewares.ws,
    },
})

interface WsBehavior {
    message: (ws: unknown, message: ArrayBuffer, isBinary: boolean) => Promise<void>
}
/** The WebSocket behaviour initServer registered, read once right after the start. */
const wsCall = fakeApp.ws.mock.calls[0] as [string, WsBehavior] | undefined
if (wsCall === undefined) throw new Error('the WebSocket behaviour was not registered')
const wsBehavior: WsBehavior = wsCall[1]

/** A GET of the probe route through the server's handler; its status line. */
const get = async (userId: string | null): Promise<string> => {
    let status = '200 OK'
    let done: () => void = () => {}
    const finished = new Promise<void>((resolve) => {
        done = resolve
    })
    const res = {
        cork: (cb: () => void) => {
            cb()
            return res
        },
        onAborted: () => res,
        onData: () => res,
        writeStatus: (line: string) => {
            status = line
            return res
        },
        writeHeader: () => res,
        end: () => {
            done()
            return res
        },
        close: () => {
            done()
            return res
        },
    }
    const headers: Record<string, string> = userId === null ? {} : { 'x-test-user': userId }
    const req = {
        getUrl: () => '/api/probe',
        getMethod: () => 'get',
        getQuery: () => '',
        getParameter: () => '',
        getHeader: (name: string) => headers[name] ?? '',
        forEach: (cb: (key: string, value: string) => void) => {
            for (const [key, value] of Object.entries(headers)) cb(key, value)
        },
    }
    const handler = handlers.get('get /api/probe')
    if (handler === undefined) throw new Error('the probe route was not registered')
    await handler(res, req)
    await finished
    return status
}

/** A message to the probe route through the server's WebSocket handler; the reply it sent. */
const message = async (role: string): Promise<WsResponseData> => {
    const userData = {
        uuid: 'u-1',
        userId: '7',
        sessionId: 's-1',
        userToken: 't-1',
        role,
        auth: staffAuth(),
    } as unknown as UserConnection
    const sent: string[] = []
    const ws = {
        getUserData: () => userData,
        cork: (cb: () => void) => {
            cb()
        },
        send: (data: string) => {
            sent.push(data)
            return 1
        },
    }
    const json = JSON.stringify({ event: 'api/probe', id: 'r-1', timestamp: 1, payload: null })
    await wsBehavior.message(ws, new TextEncoder().encode(json).buffer, false)
    if (sent.length !== 1) throw new Error(`expected one reply, got ${String(sent.length)}`)
    return JSON.parse(sent[0] ?? '') as WsResponseData
}

describe('initServer hands the middleware maps to the executor', () => {
    it('HTTP: auth_guard answers 401 without a user, can: 403 without the permission, 200 with it', async () => {
        expect(await get(null)).toMatch(/^401/)
        expect(findRole).not.toHaveBeenCalled()

        findRole.mockResolvedValue('user')
        expect(await get('7')).toMatch(/^403/)
        expect(httpHandler).not.toHaveBeenCalled()

        findRole.mockResolvedValue('admin')
        expect(await get('7')).toMatch(/^200/)
        expect(httpHandler).toHaveBeenCalledOnce()
    })

    it('WS: ws_can: refuses a role without the permission and lets one with it reach the handler', async () => {
        expect(await message('user')).toMatchObject({
            status: '403',
            data: { status: 'error', code: 'forbidden' },
        })
        expect(wsHandler).not.toHaveBeenCalled()

        expect(await message('admin')).toMatchObject({ status: '200', data: { status: 'ok' } })
        expect(wsHandler).toHaveBeenCalledOnce()
    })
})
