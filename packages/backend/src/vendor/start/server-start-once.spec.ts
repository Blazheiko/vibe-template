import { describe, expect, it, vi } from 'vitest'

// initServer starts the server once per process: a second call that overlaps a start in progress is
// refused before it registers a route, as a call after the start is. Two calls run side by side
// here, with a listen that answers on the next turn of the event loop.

const registered: string[] = []
let listenCalls = 0
const fakeApp = {
    ws: vi.fn((path: string) => {
        registered.push(`ws ${path}`)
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
            vi.fn((path: string) => {
                registered.push(`${method} ${path}`)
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
vi.mock('#vendor/utils/network/ws-handlers.js', () => ({
    onMessage: vi.fn(),
    onOpen: vi.fn(),
    onClose: vi.fn(),
    handleUpgrade: vi.fn(),
    closeAllWs: vi.fn(),
}))

const { initServer } = await import('./server.js')
const { middlewareMaps } = await import('#vendor/utils/middlewares/core/middleware-maps.js')

const routesWith = (maps: object) =>
    ({
        httpRoutes: [],
        wsRoutesByUrl: new Map(),
        sourceHttpRoutes: [],
        sourceWsRoutes: [],
        middlewares: maps,
    }) as never

describe('initServer runs once', () => {
    it('refuses a call that overlaps a start in progress, before it registers anything', async () => {
        const first = { http: {}, ws: {} }
        const second = { http: {}, ws: {} }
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
        expect(middlewareMaps()).toBe(first)
    })
})
