import { describe, expect, it, vi } from 'vitest'

import type { HttpContext, Middleware, MiddlewareMaps } from '#vendor/types/types.js'

// initServer starts the server once per process: a second call that overlaps a start in progress is
// refused before it registers a route, as a call after the start is. Two calls run side by side
// here, with a listen that answers on the next turn of the event loop; the handlers registered then
// run the middlewares of the first start, on both transports.

type Handler = (res: unknown, req: unknown) => Promise<void>
interface WsBehavior {
    message: (ws: unknown, message: ArrayBuffer, isBinary: boolean) => unknown
}
const registered: string[] = []
const handlers = new Map<string, Handler>()
let wsBehavior: WsBehavior | undefined
let listenCalls = 0
const fakeApp = {
    ws: vi.fn((path: string, behavior: WsBehavior) => {
        registered.push(`ws ${path}`)
        wsBehavior = behavior
    }),
    listen: vi.fn((_host: string, _port: number, cb: (token: unknown) => void) => {
        listenCalls++
        setTimeout(() => {
            cb({})
        }, 0)
    }),
    ...Object.fromEntries(
        ['get', 'post', 'put', 'patch', 'del', 'any', 'options'].map((method) => [
            method,
            vi.fn((path: string, handler: Handler) => {
                registered.push(`${method} ${path}`)
                handlers.set(`${method} ${path}`, handler)
            }),
        ]),
    ),
}
vi.mock('uWebSockets.js', () => ({ App: () => fakeApp, us_listen_socket_close: vi.fn() }))
vi.mock('#vendor/start/static-server.js', () => ({
    cacheStaticSource: vi.fn().mockResolvedValue(null),
    staticHandler: vi.fn(),
    staticCacheHandler: vi.fn(),
}))
vi.mock('#vendor/utils/network/get-ip.js', () => ({ default: () => '127.0.0.1' }))
const onMessage = vi.hoisted(() => vi.fn())
vi.mock('#vendor/utils/network/ws-handlers.js', () => ({
    onMessage,
    onOpen: vi.fn(),
    onClose: vi.fn(),
    handleUpgrade: vi.fn(),
    closeAllWs: vi.fn(),
}))

const { initServer } = await import('./server.js')
const { routesHandler } = await import('./router.js')
const { defineRawRoute } = await import('#vendor/routing/define-raw-route.js')

/** The names of the starts whose `mark` middleware ran, in order. */
const ran: string[] = []
const mapsOf = (name: string): MiddlewareMaps => {
    const mark: Middleware = async (_context: HttpContext, next) => {
        ran.push(name)
        await next()
    }
    return { http: { mark }, ws: {} }
}

const httpRoutes = [
    defineRawRoute({
        url: 'probe',
        method: 'get',
        middlewares: ['mark'],
        handler: () => ({ status: 'ok' }),
    }),
]
const routesWith = (maps: MiddlewareMaps) =>
    ({
        httpRoutes: routesHandler(httpRoutes),
        wsRoutesByUrl: {},
        sourceHttpRoutes: httpRoutes,
        sourceWsRoutes: [],
        middlewares: maps,
    }) as never

/** A GET of the probe route through the handler the start registered; its status line. */
const get = async (): Promise<string> => {
    let status = '200 OK'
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
        end: () => res,
        close: () => res,
    }
    const req = {
        getUrl: () => '/api/probe',
        getMethod: () => 'get',
        getQuery: () => '',
        getParameter: () => '',
        getHeader: () => '',
        forEach: () => undefined,
    }
    const handler = handlers.get('get /api/probe')
    if (handler === undefined) throw new Error('the probe route was not registered')
    await handler(res, req)
    return status
}

describe('initServer runs once', () => {
    it('refuses a call that overlaps a start in progress, before it registers anything', async () => {
        const first = mapsOf('first')
        const second = mapsOf('second')
        const [one, two] = await Promise.allSettled([
            initServer(routesWith(first)),
            initServer(routesWith(second)),
        ])

        expect(one.status).toBe('fulfilled')
        expect(two.status).toBe('rejected')
        expect(two.status === 'rejected' ? String(two.reason) : '').toContain('already started')
        // One start's routes, registered once, and one listen.
        expect(new Set(registered).size).toBe(registered.length)
        expect(listenCalls).toBe(1)

        // The registered handlers run the first start's middlewares.
        expect(await get()).toMatch(/^200/)
        expect(ran).toEqual(['first'])
        if (wsBehavior === undefined) throw new Error('the WebSocket behaviour was not registered')
        await wsBehavior.message({}, new ArrayBuffer(0), false)
        expect(onMessage.mock.calls[0]?.[4]).toBe(first.ws)
    })
})
