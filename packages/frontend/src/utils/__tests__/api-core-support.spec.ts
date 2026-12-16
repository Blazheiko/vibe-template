// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

// main/* and the support chat history go through their contracts (ADR 0005). The
// request is what the transport gets: the method, the URL and the options of the caller.

vi.mock('@/composables/useWebSocketConnection', () => ({
    useWebSocketConnection: () => ({ websocketApi: vi.fn() }),
}))
vi.mock('../event-bus', () => ({ useEventBus: () => ({ emit: vi.fn() }) }))

const http = vi.hoisted(() => vi.fn())
vi.mock('../base-api', () => ({ default: { http } }))

beforeEach(() => {
    http.mockReset()
    http.mockResolvedValue({
        data: { status: 'success', items: [], nextCursor: null },
        error: null,
    })
})

describe('main and support calls', () => {
    it('main/init and main/update-ws-token', async () => {
        const { mainApi } = await import('@/endpoints')

        await mainApi.init()
        expect(http.mock.lastCall?.slice(0, 2)).toEqual(['GET', '/api/main/init'])
        await mainApi.updateWsToken()
        expect(http.mock.lastCall?.slice(0, 2)).toEqual(['GET', '/api/main/update-ws-token'])
    })

    it('the latest page of the chat history, then the one a cursor names, with the signal', async () => {
        const { supportApi } = await import('@/modules/support/api')
        const controller = new AbortController()

        await supportApi.getChatHistory({ signal: controller.signal })
        expect(http.mock.lastCall?.slice(0, 2)).toEqual(['GET', '/api/support/chat/history'])
        expect(http.mock.lastCall?.[3]).toEqual({ signal: controller.signal })

        await supportApi.getChatHistory({ cursor: 'v1.abc' })
        expect(http.mock.lastCall?.slice(0, 2)).toEqual([
            'GET',
            '/api/support/chat/history?cursor=v1.abc',
        ])
    })

    it('reads a page and tells a failure from an empty conversation', async () => {
        const { supportApi } = await import('@/modules/support/api')
        const message = {
            id: '1',
            role: 'user',
            content: 'hi',
            screenshots: null,
            createdAt: '2026-11-11T00:00:00.000Z',
        }
        http.mockResolvedValueOnce({
            data: { status: 'success', items: [message], nextCursor: 'v1.abc' },
            error: null,
        })
        expect(await supportApi.getChatHistory()).toEqual({
            messages: [message],
            nextCursor: 'v1.abc',
        })

        http.mockResolvedValueOnce({
            data: { status: 'error', code: 'internal_error', message: 'x' },
            error: { code: 'internal_error', transportCode: 500, message: 'x' },
        })
        expect(await supportApi.getChatHistory()).toBeNull()

        http.mockResolvedValueOnce({
            data: {
                status: 'error',
                code: 'bad_request',
                message: 'Invalid cursor',
                reason: 'invalid_cursor',
            },
            error: { code: 'bad_request', transportCode: 400, message: 'Invalid cursor' },
        })
        expect(await supportApi.getChatHistory({ cursor: 'stale' })).toBe('invalid_cursor')
    })

    it('deletes the chat history', async () => {
        const { supportApi } = await import('@/modules/support/api')

        expect(await supportApi.deleteChatHistory()).toBe(true)
        expect(http.mock.lastCall?.slice(0, 2)).toEqual(['DELETE', '/api/support/chat/history'])
    })
})
