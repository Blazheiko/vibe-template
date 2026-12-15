import { describe, expect, it, vi } from 'vitest'

import type { QueueWorker } from '#vendor/queue/worker.js'
import { startAppQueueWorker } from './app-queue-worker.js'

const fakeWorker = () => {
    const start = vi.fn()
    const worker: QueueWorker = {
        start,
        pause: vi.fn(),
        stop: vi.fn(() => Promise.resolve()),
        runOnce: vi.fn(),
    }
    return { worker, start }
}

describe('startAppQueueWorker', () => {
    it('starts the worker when QUEUE_ENABLED', () => {
        const { worker, start } = fakeWorker()
        expect(startAppQueueWorker(worker, { enabled: true }, { info: vi.fn() })).toBe(true)
        expect(start).toHaveBeenCalledTimes(1)
    })

    it('QUEUE_ENABLED=false: no worker, one log line', () => {
        const { worker, start } = fakeWorker()
        const log = { info: vi.fn() }
        expect(startAppQueueWorker(worker, { enabled: false }, log)).toBe(false)
        expect(start).not.toHaveBeenCalled()
        expect(log.info).toHaveBeenCalledWith(expect.stringContaining('QUEUE_ENABLED=false'))
    })
})
