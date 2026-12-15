import { connect, createServer, type Socket } from 'node:net'

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import type * as Server from './server.js'

/**
 * The graceful stop on a real uWebSockets.js server: after stopServer() a request on a keep-alive
 * connection that is already open gets 503 and its connection closed; a request in flight finishes
 * during drainHttp and closes its connection with its answer; a request longer than the drain is
 * reported once and does not hold the stop.
 */

const getFreePort = () =>
    new Promise<number>((resolve, reject) => {
        const probe = createServer()
        probe.once('error', reject)
        probe.listen(0, '127.0.0.1', () => {
            const address = probe.address()
            probe.close(() => {
                resolve(typeof address === 'object' && address !== null ? address.port : 0)
            })
        })
    })

const PORT = await getFreePort()

const { warn } = vi.hoisted(() => ({ warn: vi.fn() }))
vi.mock('#vendor/utils/logger.js', () => {
    const logger = {
        error: vi.fn(),
        warn,
        info: vi.fn(),
        debug: vi.fn(),
        child: (): unknown => logger,
    }
    return { default: logger }
})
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
vi.mock('#config/rate-limit.js', () => ({
    default: {
        httpGlobal: { windowMs: 60_000, max: 1000 },
        wsUpgrade: { windowMs: 60_000, max: 1000 },
        configError: null,
    },
}))
vi.mock('#vendor/utils/session/session-handler.js', () => ({ wsSessionHandler: vi.fn() }))

const barrier = () => {
    let release: () => void = () => undefined
    let entered: () => void = () => undefined
    const gate = new Promise<void>((resolve) => {
        release = resolve
    })
    const reached = new Promise<void>((resolve) => {
        entered = resolve
    })
    return { gate, reached, release, entered }
}
const short = barrier()
const long = barrier()

const routes = [
    { method: 'get', url: 'api/stop/fast', middlewares: [], handler: () => ({ ok: true }) },
    {
        method: 'get',
        url: 'api/stop/short',
        middlewares: [],
        handler: async () => {
            short.entered()
            await short.gate
            return { ok: 'short' }
        },
    },
    {
        method: 'get',
        url: 'api/stop/long',
        middlewares: [],
        handler: async () => {
            long.entered()
            await long.gate
            return { ok: 'long' }
        },
    },
]

interface Answer {
    status: number
    headers: Map<string, string>
    body: string
}

/** One keep-alive connection: send requests, read the answers in order, see when it closes. */
const openConnection = async () => {
    const socket: Socket = connect(PORT, '127.0.0.1')
    await new Promise<void>((resolve, reject) => {
        socket.once('connect', resolve)
        socket.once('error', reject)
    })
    let data = Buffer.alloc(0)
    let waiter: (() => void) | undefined
    const closed = new Promise<void>((resolve) => {
        socket.once('close', () => {
            resolve()
        })
    })
    socket.on('data', (chunk: Buffer) => {
        data = Buffer.concat([data, chunk])
        waiter?.()
    })
    const parse = (): Answer | null => {
        const end = data.indexOf('\r\n\r\n')
        if (end === -1) return null
        const [statusLine = '', ...lines] = data.subarray(0, end).toString().split('\r\n')
        const headers = new Map<string, string>()
        for (const line of lines) {
            const colon = line.indexOf(':')
            headers.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim())
        }
        const length = Number(headers.get('content-length') ?? '0')
        if (data.byteLength < end + 4 + length) return null
        const body = data.subarray(end + 4, end + 4 + length).toString()
        data = data.subarray(end + 4 + length)
        return { status: Number(statusLine.split(' ')[1]), headers, body }
    }
    const answer = async (): Promise<Answer> => {
        for (;;) {
            const parsed = parse()
            if (parsed !== null) return parsed
            await new Promise<void>((resolve) => {
                waiter = resolve
            })
        }
    }
    const get = (path: string): void => {
        socket.write(`GET ${path} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n`)
    }
    return { socket, get, answer, closed }
}

let server: typeof Server

beforeAll(async () => {
    server = await import('./server.js')
    await server.initServer({
        middlewares: { http: {}, ws: {} },
        httpRoutes: routes.map((route) => ({ ...route, responseCheck: null })),
        wsRoutesByUrl: new Map(),
        sourceHttpRoutes: [],
        sourceWsRoutes: [],
    } as never)
})

afterAll(async () => {
    short.release()
    long.release()
    await server.stopServer('test')
})

describe('stopServer and drainHttp on a real uWS server', () => {
    it('refuses new requests on open keep-alive connections, lets running ones finish', async () => {
        // A: a keep-alive connection with one answered request.
        const a = await openConnection()
        a.get('/api/stop/fast')
        const first = await a.answer()
        expect(first.status).toBe(200)
        expect(first.headers.get('connection')).not.toBe('close')

        // B and C: requests in flight when the stop begins.
        const b = await openConnection()
        b.get('/api/stop/short')
        await short.reached
        const c = await openConnection()
        c.get('/api/stop/long')
        await long.reached
        expect(server.httpRequestsInFlight()).toBe(2)

        await server.stopServer('test')

        // A new request on A: 503 and the connection closes.
        a.get('/api/stop/fast')
        const refused = await a.answer()
        expect(refused.status).toBe(503)
        expect(refused.headers.get('connection')).toBe('close')
        expect(JSON.parse(refused.body)).toMatchObject({ code: 'service_unavailable' })
        await a.closed

        // B finishes during the drain and closes its connection; C runs past the bound.
        const drained = server.drainHttp(300)
        short.release()
        const answered = await b.answer()
        expect(answered.status).toBe(200)
        expect(answered.body).toBe('{"ok":"short"}')
        expect(answered.headers.get('connection')).toBe('close')
        await b.closed

        const started = performance.now()
        expect(await drained).toBe(false)
        expect(performance.now() - started).toBeLessThan(1_000)
        expect(warn).toHaveBeenCalledWith(
            expect.objectContaining({ requestsInFlight: 1, drainMs: 300 }),
            'Shutdown: HTTP requests still running after the drain',
        )

        // C still gets its answer, and its connection closes.
        long.release()
        const late = await c.answer()
        expect(late.status).toBe(200)
        expect(late.headers.get('connection')).toBe('close')
        await c.closed
        expect(server.httpRequestsInFlight()).toBe(0)
        expect(await server.drainHttp(300)).toBe(true)
    })
})
