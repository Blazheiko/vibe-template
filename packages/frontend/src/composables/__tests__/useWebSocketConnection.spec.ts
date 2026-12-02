import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref, shallowRef, watch, type Ref } from 'vue'
import { at } from '../../__tests__/at'

// feat-151 (review 2026-11-10, M8): a socket the client closed on purpose — a sign-out, or an
// old socket replaced by a new one — is not a lost connection. vueuse reports every close
// through onDisconnected, also long after the socket stopped being the current one, so the
// composable has to tell them apart. The fake below keeps vueuse's order of events: close()
// drops the current socket at once, the socket's close event arrives later.

interface FakeSocket {
    id: number
    binaryType: string
}

interface Options {
    onConnected: (socket: FakeSocket) => void
    onDisconnected: (socket: FakeSocket, event: { code: number; reason: string }) => void
    onMessage: (socket: FakeSocket, event: { data: string }) => void
}

const fake = vi.hoisted(() => {
    const state: {
        options: unknown
        sockets: { id: number; binaryType: string }[]
        sent: string[]
        opens: number
    } = { options: undefined, sockets: [], sent: [], opens: 0 }
    return state
})

const status = ref<'OPEN' | 'CONNECTING' | 'CLOSED'>('CLOSED')
// Shallow, as a real WebSocket in a ref is: Vue does not wrap it in a proxy.
const ws = shallowRef<FakeSocket | undefined>(undefined)

vi.mock('@vueuse/core', () => ({
    useWebSocket: (url: Ref<string>, options: unknown) => {
        fake.options = options
        const close = (): void => {
            ws.value = undefined
            status.value = 'CLOSED'
        }
        const open = (): void => {
            close()
            fake.opens += 1
            const socket = { id: fake.sockets.length + 1, binaryType: '' }
            fake.sockets.push(socket)
            ws.value = socket
            status.value = 'CONNECTING'
        }
        const send = (data: string): boolean => {
            fake.sent.push(data)
            return true
        }
        // As vueuse does (autoConnect): a new URL opens a socket on the next tick.
        watch(url, open)
        return { status, ws, open, close, send }
    },
}))

const updateWsToken = vi.hoisted(() => vi.fn())
vi.mock('@/utils/api', () => ({ mainApi: { updateWsToken } }))
vi.mock('@/composables/useBroadcastHandler', () => ({
    useBroadcastHandler: () => ({ handleBroadcast: vi.fn() }),
}))
vi.mock('@/utils/sentry-service', () => ({ sentryService: { captureException: vi.fn() } }))
vi.mock('@/utils/sentry-payload-summary', () => ({ reportValidationFailure: vi.fn() }))
vi.mock('@/utils/app-type', () => ({ getCurrentAppType: () => 'web' }))

const URL = 'ws://localhost/ws'

const options = (): Options => fake.options as Options

/** The socket reaches "open", as vueuse reports it. */
const connect = (socket: FakeSocket): void => {
    status.value = 'OPEN'
    options().onConnected(socket)
}

const closeEvent = (code: number) => ({ code, reason: '' })

const currentSocket = (): FakeSocket => {
    if (fake.sockets.length === 0) throw new Error('no socket was opened')
    return at(fake.sockets, fake.sockets.length - 1, 'socket')
}

const load = async () => {
    const connection = (await import('../useWebSocketConnection')).useWebSocketConnection()
    return {
        ...connection,
        /** websocketOpen, then the tick on which vueuse opens the socket for a new URL. */
        websocketOpen: async (url: string, token: string): Promise<void> => {
            connection.websocketOpen(url, token)
            await nextTick()
        },
    }
}

beforeEach(() => {
    vi.resetModules()
    vi.useFakeTimers()
    vi.clearAllMocks()
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    fake.sockets.length = 0
    fake.sent.length = 0
    fake.opens = 0
    status.value = 'CLOSED'
    ws.value = undefined
    updateWsToken.mockResolvedValue({ data: null, error: { message: 'x', transportCode: 401 } })
})

describe('useWebSocketConnection: a socket closed on purpose', () => {
    it('does not reconnect or refresh the token after websocketClose (a sign-out)', async () => {
        const { websocketOpen, websocketClose } = await load()
        await websocketOpen(URL, 'token-1')
        const socket = currentSocket()
        connect(socket)

        websocketClose()
        options().onDisconnected(socket, closeEvent(1000))
        await vi.advanceTimersByTimeAsync(60_000)

        expect(fake.opens).toBe(1)
        expect(updateWsToken).not.toHaveBeenCalled()
    })

    it('keeps the requests of the new socket when the close of the replaced one arrives', async () => {
        const { websocketOpen, websocketApi } = await load()
        await websocketOpen(URL, 'token-1')
        const first = currentSocket()
        connect(first)

        // A token refresh over a live connection (a password change): same URL, new socket.
        await websocketOpen(URL, 'token-2')
        const second = currentSocket()
        expect(second).not.toBe(first)
        connect(second)

        let settled: 'resolved' | 'rejected' | undefined
        const request = websocketApi('support/chat', { message: 'hi' }).then(
            (reply) => {
                settled = 'resolved'
                return reply
            },
            (error: unknown) => {
                settled = 'rejected'
                throw error
            },
        )
        const { event, id } = JSON.parse(fake.sent[fake.sent.length - 1] ?? '{}') as {
            event: string
            id?: string
        }

        options().onDisconnected(first, closeEvent(1000))
        await vi.advanceTimersByTimeAsync(6000)

        expect(settled).toBeUndefined()
        expect(fake.opens).toBe(2)
        expect(ws.value).toBe(second)

        options().onMessage(second, {
            data: JSON.stringify({ event, id, status: 'ok', payload: { ok: true }, timestamp: 1 }),
        })
        await expect(request).resolves.toMatchObject({ event })
    })

    it('rejects the requests of the old socket at the moment it is replaced', async () => {
        const { websocketOpen, websocketApi } = await load()
        await websocketOpen(URL, 'token-1')
        connect(currentSocket())
        const outcome = websocketApi('support/chat', { message: 'hi' }).then(
            () => 'resolved',
            (error: unknown) => (error instanceof Error ? error.message : String(error)),
        )

        await websocketOpen(URL, 'token-2')

        expect(await outcome).toBe('WebSocket connection reset')
    })

    it('classifies a refused handshake of the new socket on its own, not by the old one', async () => {
        const { websocketOpen } = await load()
        await websocketOpen(URL, 'token-1')
        connect(currentSocket())

        await websocketOpen(URL, 'token-2')
        const second = currentSocket()
        // The new socket never opens: the upgrade was refused (1006 without "open").
        options().onDisconnected(second, closeEvent(1006))
        await vi.advanceTimersByTimeAsync(0)

        expect(updateWsToken).toHaveBeenCalledTimes(1)
    })
})

describe('useWebSocketConnection: a lost connection', () => {
    // feat-196: a WS token opens one connection. The token of the lost socket is spent, so a
    // reconnect asks for a new one instead of trying the old one again.
    const newToken = () => {
        updateWsToken.mockResolvedValue({
            data: { status: 'ok', wsUrl: URL, wsToken: 'token-2' },
            error: null,
        })
    }

    it('reconnects after 5 seconds with a new token when the current socket drops', async () => {
        const { websocketOpen } = await load()
        await websocketOpen(URL, 'token-1')
        const socket = currentSocket()
        connect(socket)
        newToken()

        options().onDisconnected(socket, closeEvent(1006))
        await vi.advanceTimersByTimeAsync(4999)
        expect(fake.opens).toBe(1)
        expect(updateWsToken).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(1)

        expect(updateWsToken).toHaveBeenCalledTimes(1)
        expect(fake.opens).toBe(2)
    })

    it('reconnects when the heartbeat closed the socket (no pong): that close is not the app’s', async () => {
        const { websocketOpen } = await load()
        await websocketOpen(URL, 'token-1')
        const socket = currentSocket()
        connect(socket)
        newToken()

        // vueuse's heartbeat calls its own close(): the current socket is dropped, then its
        // close event arrives.
        ws.value = undefined
        status.value = 'CLOSED'
        options().onDisconnected(socket, closeEvent(1000))
        await vi.advanceTimersByTimeAsync(5000)

        expect(updateWsToken).toHaveBeenCalledTimes(1)
        expect(fake.opens).toBe(2)
    })

    it('does not try the spent token again when no new one can be taken', async () => {
        const { websocketOpen } = await load()
        await websocketOpen(URL, 'token-1')
        const socket = currentSocket()
        connect(socket)
        // The session is gone: the token request answers 401.

        options().onDisconnected(socket, closeEvent(1006))
        await vi.advanceTimersByTimeAsync(5000)

        expect(updateWsToken).toHaveBeenCalledTimes(1)
        expect(fake.opens).toBe(1)
    })

    it('rejects pending requests when the connection is lost', async () => {
        const { websocketOpen, websocketApi } = await load()
        await websocketOpen(URL, 'token-1')
        const socket = currentSocket()
        connect(socket)
        const outcome = websocketApi('support/chat', {}).then(
            () => 'resolved',
            (error: unknown) => (error instanceof Error ? error.message : String(error)),
        )

        options().onDisconnected(socket, closeEvent(1006))

        expect(await outcome).toBe('WebSocket connection reset')
    })
})

// feat-180 (ADR 0006, Д-WS1): a reply is matched to its request by the request's `id`, not by its
// event. Before, a second request of the same event was refused while the first was pending.
describe('useWebSocketConnection: request correlation by id', () => {
    const sentRequests = (): { event: string; id?: string; payload: unknown }[] =>
        fake.sent.map(
            (data) => JSON.parse(data) as { event: string; id?: string; payload: unknown },
        )

    const reply = (socket: FakeSocket, request: { event: string; id?: string }, data: unknown) => {
        options().onMessage(socket, {
            data: JSON.stringify({
                event: request.event,
                ...(request.id !== undefined ? { id: request.id } : {}),
                status: '200',
                error: null,
                data,
                timestamp: 1,
            }),
        })
    }

    it('sends an id with every request, a new one each time', async () => {
        const { websocketOpen, websocketApi } = await load()
        await websocketOpen(URL, 'token-1')
        connect(currentSocket())

        void websocketApi('support/chat', { message: 'a' }).catch(() => undefined)
        void websocketApi('support/open', {}).catch(() => undefined)

        const first = at(sentRequests(), 0, 'request')
        const second = at(sentRequests(), 1, 'request')
        expect(typeof first.id).toBe('string')
        expect(first.id).not.toBe(second.id)
    })

    it('two requests of one event are in flight together and each gets its own reply', async () => {
        const { websocketOpen, websocketApi } = await load()
        await websocketOpen(URL, 'token-1')
        const socket = currentSocket()
        connect(socket)

        const one = websocketApi('support/chat', { message: 'one' })
        const two = websocketApi('support/chat', { message: 'two' })
        const first = at(sentRequests(), 0, 'request')
        const second = at(sentRequests(), 1, 'request')
        expect(first.event).toBe(second.event)

        // The replies come back in the other order.
        reply(socket, second, { answer: 'two' })
        reply(socket, first, { answer: 'one' })

        await expect(one).resolves.toMatchObject({ data: { answer: 'one' } })
        await expect(two).resolves.toMatchObject({ data: { answer: 'two' } })
    })

    it('a reply without the id of a pending request settles nothing', async () => {
        const { websocketOpen, websocketApi } = await load()
        await websocketOpen(URL, 'token-1')
        const socket = currentSocket()
        connect(socket)

        let settled = false
        void websocketApi('support/chat', { message: 'one' }).then(
            () => {
                settled = true
            },
            () => {
                settled = true
            },
        )
        const request = at(sentRequests(), 0, 'request')

        reply(socket, { event: request.event }, { answer: 'no id' })
        reply(socket, { event: request.event, id: 'someone-else' }, { answer: 'other' })
        await vi.advanceTimersByTimeAsync(0)

        expect(settled).toBe(false)
    })
})

// feat-221: a password change renews the session in its HTTP answer, but the server closes the
// old session's sockets with 4001 first. A token refresh started by that close carried the old
// cookie, got 401 and signed the user out.
describe('useWebSocketConnection: reconnect suspended while the session is renewed', () => {
    const openRenewable = async () => {
        const connection = await load()
        await connection.websocketOpen(URL, 'token-1')
        const socket = currentSocket()
        connect(socket)
        return { ...connection, socket }
    }

    it('takes no token for a 4001 that arrives before the answer, and opens the renewed one', async () => {
        const { websocketOpen, suspendReconnect, resumeReconnect, socket } = await openRenewable()
        const { useEventBus } = await import('@/utils/event-bus')
        const signedOut = vi.fn()
        useEventBus().on('unauthorized', signedOut)

        suspendReconnect()
        // The server closed the socket of the old session; the HTTP answer has not come yet.
        options().onDisconnected(socket, closeEvent(4001))
        await vi.advanceTimersByTimeAsync(60_000)
        expect(updateWsToken).not.toHaveBeenCalled()

        // The answer: the renewed session and its WS token.
        await websocketOpen(URL, 'renewed-token')
        resumeReconnect()
        await vi.advanceTimersByTimeAsync(60_000)

        expect(updateWsToken).not.toHaveBeenCalled()
        expect(signedOut).not.toHaveBeenCalled()
        expect(fake.opens).toBe(2)
        useEventBus().off('unauthorized', signedOut)
    })

    it('runs the refresh it held back once resumed without a new socket', async () => {
        const { suspendReconnect, resumeReconnect, socket } = await openRenewable()
        updateWsToken.mockResolvedValue({
            data: { status: 'ok', wsUrl: URL, wsToken: 'token-2' },
            error: null,
        })

        suspendReconnect()
        options().onDisconnected(socket, closeEvent(4001))
        await vi.advanceTimersByTimeAsync(0)
        expect(updateWsToken).not.toHaveBeenCalled()

        resumeReconnect()
        await vi.advanceTimersByTimeAsync(0)

        expect(updateWsToken).toHaveBeenCalledOnce()
        expect(fake.opens).toBe(2)
    })

    it('holds back a delayed reconnect as well', async () => {
        const { suspendReconnect, resumeReconnect, socket } = await openRenewable()

        suspendReconnect()
        options().onDisconnected(socket, closeEvent(1006))
        await vi.advanceTimersByTimeAsync(60_000)
        expect(updateWsToken).not.toHaveBeenCalled()

        resumeReconnect()
        await vi.advanceTimersByTimeAsync(0)
        expect(updateWsToken).toHaveBeenCalledOnce()
    })

    it('does nothing on resume when nothing was held back', async () => {
        const { suspendReconnect, resumeReconnect } = await openRenewable()

        suspendReconnect()
        resumeReconnect()
        await vi.advanceTimersByTimeAsync(60_000)

        expect(updateWsToken).not.toHaveBeenCalled()
        expect(fake.opens).toBe(1)
    })
})

// feat-232 (review 2026-11-19): the browser's `open` comes while the server may still check the
// session; an event sent then misses the socket. The profile is re-read on the server's
// `service:connection_ready`, sent once the socket is registered.
describe('useWebSocketConnection: ready signal', () => {
    it('emits ws_ready on service:connection_ready, not on the browser open', async () => {
        const { useEventBus } = await import('@/utils/event-bus')
        const ready = vi.fn()
        useEventBus().on('ws_ready', ready)
        const { websocketOpen } = await load()
        await websocketOpen(URL, 'token-ready')
        const socket = currentSocket()

        connect(socket)
        options().onMessage(socket, {
            data: JSON.stringify({
                event: 'service:connection_established',
                status: '200',
                error: null,
                timestamp: 1,
                data: { socket_id: 's', activity_timeout: 30 },
            }),
        })
        await nextTick()
        expect(ready).not.toHaveBeenCalled()

        options().onMessage(socket, {
            data: JSON.stringify({
                event: 'service:connection_ready',
                status: '200',
                error: null,
                timestamp: 2,
                data: { socket_id: 's' },
            }),
        })
        await vi.waitFor(() => {
            expect(ready).toHaveBeenCalledOnce()
        })
        useEventBus().off('ws_ready', ready)
    })
})

// feat-306 (Р10): the header shows "Offline"/"Reconnecting…" only for a session whose socket has
// been open. socketGeneration never goes back (useAdminChannel relies on it), so the header reads
// hasOpenedInSession: a sign-out ends the session, a stop for a 4000-4099 code does not.
describe('useWebSocketConnection: hasOpenedInSession', () => {
    it('is false until the socket opens, and false again after a sign-out', async () => {
        const { websocketOpen, websocketClose, hasOpenedInSession, socketGeneration } = await load()
        expect(hasOpenedInSession.value).toBe(false)
        await websocketOpen(URL, 'token-1')
        expect(hasOpenedInSession.value).toBe(false)
        connect(currentSocket())
        expect(hasOpenedInSession.value).toBe(true)

        websocketClose()
        expect(hasOpenedInSession.value).toBe(false)
        expect(socketGeneration.value).toBe(1)

        // Signed in again: connecting is not a reconnect.
        await websocketOpen(URL, 'token-2')
        expect(hasOpenedInSession.value).toBe(false)
    })

    it('stays true after a close with a code that forbids reconnecting', async () => {
        const { websocketOpen, hasOpenedInSession } = await load()
        await websocketOpen(URL, 'token-1')
        const socket = currentSocket()
        connect(socket)

        options().onDisconnected(socket, closeEvent(4000))
        expect(hasOpenedInSession.value).toBe(true)
    })

    // feat-306 review: a stopped socket is not reopened within its session, so the next open
    // (signing in again, without websocketClose) starts a new one: its first connect is not a
    // reconnect.
    it.each([
        ['a code that forbids reconnecting', 4000],
        ['a refused token refresh', 4001],
    ])('starts over at the next open after a stop for %s', async (_, code) => {
        const { websocketOpen, hasOpenedInSession } = await load()
        await websocketOpen(URL, 'token-1')
        const socket = currentSocket()
        connect(socket)

        options().onDisconnected(socket, closeEvent(code))
        await vi.advanceTimersByTimeAsync(60_000)
        expect(hasOpenedInSession.value).toBe(true) // "Offline" stays shown

        await websocketOpen(URL, 'token-2')
        expect(hasOpenedInSession.value).toBe(false)
        connect(currentSocket())
        expect(hasOpenedInSession.value).toBe(true)
    })
})
