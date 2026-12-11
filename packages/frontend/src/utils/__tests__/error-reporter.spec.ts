import { describe, expect, it, vi, type Mock } from 'vitest'
import type { App } from 'vue'
import type { Router } from 'vue-router'

import { createErrorReporter, type ErrorReporter } from '@/utils/error-reporter'

type FakeReporter = { [K in keyof ErrorReporter]: Mock<ErrorReporter[K]> }

const fakeReporter = (overrides: Partial<FakeReporter> = {}): FakeReporter => ({
    init: vi.fn().mockResolvedValue(undefined),
    captureException: vi.fn(),
    captureMessage: vi.fn(),
    setUser: vi.fn(),
    ...overrides,
})
const app = {} as App
const router = {} as Router

describe('the error reporter port', () => {
    it('without a reporter (no module) starts at once and sends nothing', async () => {
        const port = createErrorReporter([])
        await expect(port.init(app, router)).resolves.toBeUndefined()
        expect(() => {
            port.captureException(new Error('x'))
            port.captureMessage('m')
            port.setUser({ id: '1' })
        }).not.toThrow()
    })

    it('starts every reporter and hands each call to all of them', async () => {
        const a = fakeReporter()
        const b = fakeReporter()
        const port = createErrorReporter([a, b])
        await port.init(app, router)
        const err = new Error('boom')
        port.captureException(err, { tags: { wsEvent: 'message' } })
        port.captureMessage('ws_payload_validation_failed', 'warning')
        port.captureMessage('plain')
        port.setUser(null)
        for (const reporter of [a, b]) {
            expect(reporter.init).toHaveBeenCalledWith(app, router)
            expect(reporter.captureException).toHaveBeenCalledWith(err, {
                tags: { wsEvent: 'message' },
            })
            expect(reporter.captureMessage).toHaveBeenCalledWith(
                'ws_payload_validation_failed',
                'warning',
                undefined,
            )
            expect(reporter.captureMessage).toHaveBeenCalledWith('plain', 'info', undefined)
            expect(reporter.setUser).toHaveBeenCalledWith(null)
        }
    })

    it('a reporter that fails to start or throws never blocks the app or the next one', async () => {
        const failing = fakeReporter({
            init: vi.fn().mockRejectedValue(new Error('SDK did not load')),
            setUser: vi.fn(() => {
                throw new Error('down')
            }),
        })
        const next = fakeReporter()
        const port = createErrorReporter([failing, next])
        await expect(port.init(app, router)).resolves.toBeUndefined()
        expect(() => {
            port.setUser({ id: '7' })
        }).not.toThrow()
        expect(next.setUser).toHaveBeenCalledWith({ id: '7' })
    })

    it('an init that throws at once neither rejects nor stops the next reporter', async () => {
        const throwing = fakeReporter({
            init: vi.fn(() => {
                throw new Error('init threw before its promise')
            }),
        })
        const next = fakeReporter()
        await expect(
            createErrorReporter([throwing, next]).init(app, router),
        ).resolves.toBeUndefined()
        expect(next.init).toHaveBeenCalledWith(app, router)
    })
})
