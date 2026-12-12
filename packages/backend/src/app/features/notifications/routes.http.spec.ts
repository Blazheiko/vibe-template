import { Result } from 'better-result'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import type { HttpContext, NormalizedRouteItem } from '#vendor/types/types.js'

// The pilot of route schemas next to the route (docs/adr/0005-route-contracts.md, "Схеми біля
// маршруту"): the real notification routes, through the handler registered with uWS and the real
// response check. The middlewares are stubbed to let every request through, as if `auth_guard`
// were gone from the chain: the authenticated group still refuses a request without a user.

type Handler = (res: unknown, req: unknown) => unknown
const handlers = new Map<string, Handler>()
const fakeApp = {
    ws: vi.fn(),
    listen: vi.fn((_h: string, _p: number, cb: (token: unknown) => void) => {
        cb({})
    }),
    ...Object.fromEntries(
        ['get', 'post', 'put', 'patch', 'del', 'any'].map((method) => [
            method,
            vi.fn((path: string, handler: Handler) => {
                handlers.set(`${method} ${path}`, handler)
            }),
        ]),
    ),
}

const { logger, service, signedIn } = vi.hoisted(() => ({
    logger: {
        warn: vi.fn(),
        error: vi.fn(),
        info: vi.fn(),
        debug: vi.fn(),
        trace: vi.fn(),
        child: vi.fn(),
    },
    service: { unreadCount: vi.fn() },
    signedIn: { value: true },
}))
logger.child.mockReturnValue(logger)

vi.mock('uWebSockets.js', () => ({ App: () => fakeApp, us_listen_socket_close: vi.fn() }))
vi.mock('#vendor/utils/logger.js', () => ({ default: logger }))
vi.mock('#logger', () => ({ default: logger }))
vi.mock('#vendor/utils/network/get-ip.js', () => ({ default: () => '127.0.0.1' }))
vi.mock('#app/routes/http-routes.js', () => ({ default: [] }))
vi.mock('#app/routes/ws-routes.js', () => ({ default: [] }))
vi.mock('#vendor/utils/network/ws-handlers.js', () => ({
    onMessage: vi.fn(),
    onOpen: vi.fn(),
    onClose: vi.fn(),
    handleUpgrade: vi.fn(),
    closeAllWs: vi.fn(),
}))
vi.mock('#vendor/start/static-server.js', () => ({
    cacheStaticSource: vi.fn().mockResolvedValue(null),
    staticHandler: vi.fn(),
    staticCacheHandler: vi.fn(),
}))
vi.mock('#database/db.js', () => ({ db: {}, pool: {} }))
vi.mock('#database/redis.js', () => ({ default: {}, redisHealth: {}, withRedis: vi.fn() }))
vi.mock('./notification-center-service.js', () => ({
    notificationCenterService: service,
}))
// Every middleware passes; the request is signed in as user 7 when `signedIn.value` is set.
vi.mock('#vendor/utils/middlewares/core/execute-httpMiddlewares.js', () => ({
    default: vi.fn((_middlewares: string[], context: HttpContext) => {
        context.auth = {
            ...context.auth,
            check: () => signedIn.value,
            getUserId: () => (signedIn.value ? '7' : null),
        }
        return Promise.resolve(true)
    }),
}))
vi.stubEnv('APP_KEY', 'a'.repeat(32))

const { createResponseCheck } = await import('#vendor/validation/validate-response.js')
const { routesHandler } = await import('#vendor/start/router.js')
const { notificationRoutes } = await import('./routes.js')

const UNREAD_COUNT = 'notifications/unread-count'

/** The pilot routes, each under `<mode>/` with the response check of that mode. */
const routesIn = (mode: 'strict' | 'log'): NormalizedRouteItem[] =>
    routesHandler([notificationRoutes]).map((route) => ({
        ...route,
        // The router keeps `api/`: each mode under its own prefix.
        url: route.url.replace(/^api\//, `api/${mode}/`),
        responseCheck: createResponseCheck(route.ResponseSchema, { mode }),
    }))

interface Sent {
    status: string
    body: string | undefined
}

const get = async (path: string): Promise<Sent> => {
    let status = ''
    let body: string | undefined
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
        writeStatus: (s: string) => {
            status = s
            return res
        },
        writeHeader: () => res,
        end: (chunk?: string) => {
            body = chunk
            done()
            return res
        },
        endWithoutBody: () => {
            done()
            return res
        },
        close: () => {
            done()
            return res
        },
    }
    const req = {
        getUrl: () => `/api/${path}`,
        getMethod: () => 'get',
        getQuery: () => '',
        getParameter: () => '',
        getHeader: () => '',
        forEach: () => {},
    }
    const handler = handlers.get(`get /api/${path}`)
    if (handler === undefined) throw new Error(`no handler for ${path}`)
    await handler(res, req)
    await finished
    return { status, body }
}

describe('notification routes (schemas next to the route, authenticated group)', () => {
    beforeAll(async () => {
        const { initServer } = await import('#vendor/start/server.js')
        await initServer({
            middlewares: (await import('#app/middlewares/kernel.js')).appMiddlewares,
            httpRoutes: [...routesIn('strict'), ...routesIn('log')],
            wsRoutesByUrl: new Map(),
            sourceHttpRoutes: [],
            sourceWsRoutes: [],
        } as never)
    })

    beforeEach(() => {
        vi.clearAllMocks()
        logger.child.mockReturnValue(logger)
        signedIn.value = true
    })

    it('adds status success to the value the handler answers', async () => {
        service.unreadCount.mockResolvedValue(Result.ok({ unreadCount: 3 }))

        const sent = await get(`strict/${UNREAD_COUNT}`)

        expect(sent.status).toBe('200 OK')
        expect(JSON.parse(sent.body ?? '')).toEqual({ status: 'success', unreadCount: 3 })
        expect(service.unreadCount).toHaveBeenCalledWith(7n)
    })

    it('never calls the handler without a signed-in user, even with auth_guard out of the chain', async () => {
        signedIn.value = false

        const sent = await get(`strict/${UNREAD_COUNT}`)

        expect(sent.status).toBe('401 Unauthorized')
        expect(JSON.parse(sent.body ?? '')).toMatchObject({ status: 'error', code: 'unauthorized' })
        expect(service.unreadCount).not.toHaveBeenCalled()
    })

    describe('a value with a field the contract does not have', () => {
        beforeEach(() => {
            service.unreadCount.mockResolvedValue(
                Result.ok({ unreadCount: 3, passwordHash: 'hash-secret' }),
            )
        })

        it('strict answers a canonical 500', async () => {
            const sent = await get(`strict/${UNREAD_COUNT}`)

            expect(sent.status).toBe('500 Internal Server Error')
            expect(sent.body).not.toContain('hash-secret')
            expect(logger.error).toHaveBeenCalled()
        })

        it('log sends the answer without the field and writes a warn', async () => {
            const sent = await get(`log/${UNREAD_COUNT}`)

            expect(sent.status).toBe('200 OK')
            expect(JSON.parse(sent.body ?? '')).toEqual({ status: 'success', unreadCount: 3 })
            expect(logger.warn).toHaveBeenCalled()
        })
    })
})
