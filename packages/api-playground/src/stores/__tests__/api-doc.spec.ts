import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// A route declared through a contract (ADR 0005, 0006) is serialized with the whole
// path of its contract as `url` and in `contractPath`, not with a path relative to its group.
// The playground put the group prefix in front of it once more, so its forms sent requests of
// those routes to `/api/admin/admin/users` and the WS event `api/support/support/…`.

// One shared spy, so the test can check the call. Without `setPathPrefix` in the mock,
// `fetchRoutes()` threw a TypeError after building the routes, caught it into `store.error`, and
// the test stayed green.
const setPathPrefix = vi.fn()

vi.mock('@/stores/api-settings', () => ({
    useApiSettingsStore: () => ({
        settings: { baseUrl: 'http://api.test', globalHeaders: {} },
        setPathPrefix,
    }),
}))

const doc = {
    pathPrefix: 'api',
    httpRoutes: [
        {
            prefix: 'admin',
            group: [
                {
                    method: 'get',
                    url: '/admin/users',
                    contractPath: '/admin/users',
                    handler: null,
                },
                { method: 'get', url: '/raw', handler: null },
            ],
        },
        // A route at the top level of the table, outside any group.
        { method: 'get', url: '/ping' },
    ],
    wsRoutes: [
        {
            prefix: 'support',
            group: [
                {
                    method: 'ws',
                    url: '/support/support_chat',
                    contractPath: '/support/support_chat',
                    handler: null,
                },
            ],
        },
    ],
}

beforeEach(() => {
    setActivePinia(createPinia())
    setPathPrefix.mockClear()
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.resolve(new Response(JSON.stringify(doc), { status: 200 }))),
    )
})

afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

describe('the full URL of a route in the playground', () => {
    it('is the prefix and the contract path for a route with a contract', async () => {
        const { useApiStore } = await import('../api-doc')
        const store = useApiStore()

        await store.fetchRoutes()

        expect(store.error).toBeNull()
        expect(setPathPrefix).toHaveBeenCalledTimes(1)
        expect(setPathPrefix).toHaveBeenCalledWith('api')
        expect(store.flatHttpRoute.map((route) => route.fullUrl)).toEqual([
            'api/admin/users',
            'api/admin/raw',
            'api/ping',
        ])
        expect(store.flatWsRoute.map((route) => route.fullUrl)).toEqual([
            'api/support/support_chat',
        ])
    })
})
