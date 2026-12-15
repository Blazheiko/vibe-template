import { createServer } from 'node:net'
import { request } from 'node:http'

import { type } from '@arktype/type'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'

import { hasPg } from '../../test-support/pg-test-db.js'
import { describeIf } from '../../test-support/describe-if.js'

// feat-448: the graceful stop with the real server, the real HTTP drain, the queue worker and
// PostgreSQL. A request held before its enqueue when the stop begins still enqueues, answers and
// commits; a request longer than the drain is reported and does not hold the stop; the job the
// worker runs writes its state; and only then does the pool close.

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
const silent = vi.hoisted(() => {
    const logger = {
        error: vi.fn(),
        warn,
        info: vi.fn(),
        debug: vi.fn(),
        child: (): unknown => logger,
    }
    return logger
})
vi.mock('#logger', () => ({ default: silent }))
vi.mock('#vendor/utils/logger.js', () => ({ default: silent }))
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

const get = (path: string) =>
    new Promise<{ status: number; body: string }>((resolve, reject) => {
        const req = request({ host: '127.0.0.1', port: PORT, path, agent: false }, (res) => {
            let body = ''
            res.on('data', (chunk: Buffer) => (body += chunk.toString()))
            res.on('end', () => {
                resolve({ status: res.statusCode ?? 0, body })
            })
        })
        req.on('error', reject)
        req.end()
    })

describeIf(hasPg)('graceful stop with the queue on PostgreSQL', async () => {
    const { pool } = await import('#database/db.js')
    const server = await import('#vendor/start/server.js')
    const { createShutdown } = await import('#vendor/start/shutdown.js')
    const { createQueueWorker } = await import('#vendor/queue/worker.js')
    const { defineAppQueueJob } = await import('./define-queue-job.js')
    const { enqueue } = await import('./queue-service.js')
    const { pgQueueStore } = await import('./queue-repository.js')

    const beforeEnqueue = barrier()
    const longRequest = barrier()
    const jobRunning = barrier()
    const order: string[] = []

    const fromRequest = defineAppQueueJob({
        name: 'test.from-request',
        payload: type({ n: 'number' }),
        handle: () => Promise.resolve(undefined),
    })
    const held = defineAppQueueJob({
        name: 'test.held',
        payload: type({ n: 'number' }),
        handle: async () => {
            jobRunning.entered()
            await jobRunning.gate
            order.push('job finished')
            return undefined
        },
    })

    const routes = [
        {
            method: 'get',
            url: 'api/stop/enqueue',
            middlewares: [],
            handler: async () => {
                beforeEnqueue.entered()
                await beforeEnqueue.gate
                const result = await enqueue(fromRequest, { n: 1 })
                order.push('request enqueued')
                return { enqueued: result.enqueued }
            },
        },
        {
            method: 'get',
            url: 'api/stop/long',
            middlewares: [],
            handler: async () => {
                longRequest.entered()
                await longRequest.gate
                return { ok: true }
            },
        },
    ]

    const worker = createQueueWorker({
        store: pgQueueStore,
        jobs: [fromRequest, held],
        concurrency: 2,
        pollMs: 50,
        stopDrainMs: 5_000,
        logger: silent,
        reporter: { captureException: vi.fn() },
    })

    beforeAll(async () => {
        await pool.query('DELETE FROM jobs')
        await server.initServer({
            middlewares: { http: {}, ws: {} },
            httpRoutes: routes.map((route) => ({ ...route, responseCheck: null })),
            wsRoutesByUrl: new Map(),
            sourceHttpRoutes: [],
            sourceWsRoutes: [],
        } as never)
    })
    afterAll(() => {
        longRequest.release()
    })

    it('requests in flight enqueue and answer, the job writes its state, then the pool closes', async () => {
        // The worker runs a job held open by the test.
        await enqueue(held, { n: 0 })
        worker.start()
        await jobRunning.reached

        const answer = get('/api/stop/enqueue')
        const long = get('/api/stop/long')
        await beforeEnqueue.reached
        await longRequest.reached

        const exit = vi.fn()
        let jobStateAtClose: string[] = []
        let fromRequestAtClose = 0
        const shutdown = createShutdown({
            pauseQueue: () => {
                order.push('queue paused')
                worker.pause()
            },
            stopHandler: async (type) => {
                order.push('server stopped')
                await server.stopServer(type)
                // The request held before its enqueue goes on once the stop has begun.
                beforeEnqueue.release()
            },
            drainHttp: async (ms) => {
                const drained = await server.drainHttp(ms)
                order.push(`http drained: ${String(drained)}`)
                return drained
            },
            httpDrainMs: 500,
            stopQueue: async (options) => {
                order.push('queue stopping')
                jobRunning.release()
                await worker.stop(options)
                order.push('queue stopped')
            },
            beforeClose: () => Promise.resolve(),
            flushErrors: () => Promise.resolve(),
            closeConnections: async () => {
                const { rows } = await pool.query<{ name: string; status: string }>(
                    'SELECT name, status FROM jobs ORDER BY id',
                )
                jobStateAtClose = rows.map((row) => `${row.name}:${row.status}`)
                fromRequestAtClose = rows.filter((row) => row.name === 'test.from-request').length
                order.push('pool closed')
                await pool.end()
            },
            onError: (error) => {
                throw error
            },
            exit,
            logger: silent,
        })

        const started = performance.now()
        await shutdown.stopGracefully('SIGTERM')
        // The long request held the drain for its bound only.
        expect(performance.now() - started).toBeLessThan(4_000)

        expect(await answer).toEqual({ status: 200, body: '{"enqueued":true}' })
        expect(order).toEqual([
            'queue paused',
            'server stopped',
            'request enqueued',
            'http drained: false',
            'queue stopping',
            'job finished',
            'queue stopped',
            'pool closed',
        ])
        expect(warn).toHaveBeenCalledWith(
            expect.objectContaining({ requestsInFlight: 1, drainMs: 500 }),
            'Shutdown: HTTP requests still running after the drain',
        )
        // The job enqueued by the request is committed; the held job wrote `done` before the close.
        expect(fromRequestAtClose).toBe(1)
        expect(jobStateAtClose).toContain('test.held:done')
        expect(exit).toHaveBeenCalledWith(0)

        longRequest.release()
        expect((await long).status).toBe(200)
    })
})
