// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/composables/useWebSocketConnection', () => ({
    useWebSocketConnection: () => ({ websocketApi: vi.fn() }),
}))

vi.mock('../event-bus', () => ({ useEventBus: () => ({ emit: vi.fn() }) }))

const http = vi.hoisted(() => vi.fn())
vi.mock('../base-api', () => ({ default: { http } }))

// Through the typed client (ADR 0005): the method and the URL are the first two arguments of the
// transport; an empty body and no options follow.
const lastRequest = (): unknown[] => (http.mock.lastCall ?? []).slice(0, 2)

describe('the admin requests of the API layer', () => {
    beforeEach(() => {
        http.mockReset()
        http.mockResolvedValue({ data: null, error: null })
    })

    it('an online user is fetched by its encoded id', async () => {
        const { adminOnlineUsersApi } = await import('@/endpoints')
        await adminOnlineUsersApi.getById('a/b?c')
        expect(lastRequest()).toEqual(['GET', '/api/admin/users-online/a%2Fb%3Fc'])
    })
})
