import { describe, expect, it, vi } from 'vitest'

import { createShutdown, type ShutdownSteps } from './shutdown.js'

const recordingSteps = (
    order: string[],
    overrides: Partial<ShutdownSteps> = {},
): ShutdownSteps => ({
    pauseQueue: vi.fn(() => {
        order.push('pauseQueue')
    }),
    stopHandler: vi.fn((type: string) => {
        order.push(`stopHandler:${type}`)
        return Promise.resolve()
    }),
    drainHttp: vi.fn((ms: number) => {
        order.push(`drainHttp:${String(ms)}`)
        return Promise.resolve(true)
    }),
    httpDrainMs: 5_000,
    stopQueue: vi.fn((options: { abort: boolean }) => {
        order.push(`stopQueue:${options.abort ? 'abort' : 'drain'}`)
        return Promise.resolve()
    }),
    beforeClose: vi.fn(() => {
        order.push('beforeClose')
        return Promise.resolve()
    }),
    flushErrors: vi.fn(() => {
        order.push('flushErrors')
        return Promise.resolve()
    }),
    closeConnections: vi.fn(() => {
        order.push('closeConnections')
        return Promise.resolve()
    }),
    onError: vi.fn(),
    exit: vi.fn((code: number) => {
        order.push(`exit:${String(code)}`)
    }),
    logger: { warn: vi.fn() },
    ...overrides,
})

describe('createShutdown', () => {
    it('a graceful stop: queue paused, server, HTTP drain, queue stopped, then the connections, exit 0', async () => {
        const order: string[] = []
        await createShutdown(recordingSteps(order)).stopGracefully('SIGTERM')
        expect(order).toEqual([
            'pauseQueue',
            'stopHandler:SIGTERM',
            'drainHttp:5000',
            'stopQueue:drain',
            'beforeClose',
            'closeConnections',
            'exit:0',
        ])
    })

    it('runs once: a second signal only warns', async () => {
        const order: string[] = []
        const warn = vi.fn()
        const steps = recordingSteps(order, { logger: { warn } })
        const shutdown = createShutdown(steps)
        await Promise.all([shutdown.stopGracefully('SIGTERM'), shutdown.stopGracefully('SIGINT')])
        expect(steps.stopHandler).toHaveBeenCalledTimes(1)
        expect(warn).toHaveBeenCalledWith({ type: 'SIGINT' }, 'Shutdown already in progress')
    })

    it('an uncaught exception: no HTTP drain, the queue aborted, exit 1, without waiting the drain', async () => {
        const order: string[] = []
        const steps = recordingSteps(order, {
            // A drain that would hold the stop for its whole bound if it were called.
            drainHttp: vi.fn(() => new Promise<boolean>(() => undefined)),
            httpDrainMs: 60_000,
        })
        const started = performance.now()
        await createShutdown(steps).stopOnUncaughtException()
        expect(performance.now() - started).toBeLessThan(1_000)
        expect(steps.drainHttp).not.toHaveBeenCalled()
        expect(order).toEqual([
            'pauseQueue',
            'stopHandler:uncaughtException',
            'stopQueue:abort',
            'flushErrors',
            'exit:1',
        ])
    })

    it('a failing step is reported and the process still exits', async () => {
        const order: string[] = []
        const failure = new Error('queue stop failed')
        const steps = recordingSteps(order, { stopQueue: vi.fn(() => Promise.reject(failure)) })
        await createShutdown(steps).stopGracefully('SIGTERM')
        expect(steps.onError).toHaveBeenCalledWith(failure)
        expect(order.at(-1)).toBe('exit:0')
        expect(steps.closeConnections).not.toHaveBeenCalled()
    })
})
