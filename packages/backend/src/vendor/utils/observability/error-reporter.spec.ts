import { describe, expect, it, vi, type Mock } from 'vitest'

import { createErrorReporter, type ErrorReporter } from './error-reporter.js'

type FakeReporter = { [K in keyof ErrorReporter]: Mock<ErrorReporter[K]> }

const fakeReporter = (overrides: Partial<FakeReporter> = {}): FakeReporter => ({
    captureException: vi.fn(),
    captureMessage: vi.fn(),
    flush: vi.fn().mockResolvedValue(true),
    ...overrides,
})

describe('the error reporter port', () => {
    it('without a reporter (no module) reports nothing and flushes at once', async () => {
        const port = createErrorReporter([])
        expect(() => {
            port.captureException(new Error('x'), { route: 'r' })
            port.captureMessage('m', 'warning')
        }).not.toThrow()
        await expect(port.flush(10)).resolves.toBe(true)
    })

    it('hands every call to each reporter, with its context and level', () => {
        const a = fakeReporter()
        const b = fakeReporter()
        const port = createErrorReporter([a, b])
        const err = new Error('boom')
        port.captureException(err, { requestId: 'req-1', tags: { job: 'j' } })
        port.captureMessage('message')
        for (const reporter of [a, b]) {
            expect(reporter.captureException).toHaveBeenCalledWith(err, {
                requestId: 'req-1',
                tags: { job: 'j' },
            })
            // The level of a message without one is `error`, as the logger's records are.
            expect(reporter.captureMessage).toHaveBeenCalledWith('message', 'error', undefined)
        }
    })

    it('a reporter that throws neither reaches the caller nor stops the next one', () => {
        const failing = fakeReporter({
            captureException: vi.fn(() => {
                throw new Error('reporter down')
            }),
        })
        const next = fakeReporter()
        const port = createErrorReporter([failing, next])
        expect(() => {
            port.captureException(new Error('x'))
        }).not.toThrow()
        expect(next.captureException).toHaveBeenCalledOnce()
    })

    it('flush is true only when every reporter finished, a rejected one counts as not', async () => {
        const done = fakeReporter()
        const late = fakeReporter({ flush: vi.fn().mockResolvedValue(false) })
        const broken = fakeReporter({ flush: vi.fn().mockRejectedValue(new Error('x')) })
        await expect(createErrorReporter([done]).flush(5)).resolves.toBe(true)
        await expect(createErrorReporter([done, late]).flush(5)).resolves.toBe(false)
        await expect(createErrorReporter([done, broken]).flush(5)).resolves.toBe(false)
        expect(done.flush).toHaveBeenCalledWith(5)
    })

    it('a flush that throws at once counts as not finished and does not stop the others', async () => {
        const throwing = fakeReporter({
            flush: vi.fn(() => {
                throw new Error('flush threw before its promise')
            }),
        })
        const next = fakeReporter()
        await expect(createErrorReporter([throwing, next]).flush(5)).resolves.toBe(false)
        expect(next.flush).toHaveBeenCalledWith(5)
        await expect(createErrorReporter([next, throwing]).flush(5)).resolves.toBe(false)
    })
})

describe('errorReporter (the port)', () => {
    it('reports nowhere until reporters are registered, then to the registered ones', async () => {
        vi.resetModules()
        const port = await import('./error-reporter.js')
        // Nothing registered: a report goes nowhere and never throws.
        port.errorReporter.captureException(new Error('early'))
        await expect(port.errorReporter.flush(10)).resolves.toBe(true)

        const reporter = {
            captureException: vi.fn(),
            captureMessage: vi.fn(),
            flush: vi.fn().mockResolvedValue(true),
        }
        port.registerErrorReporters([reporter])
        port.errorReporter.captureException(new Error('late'), { route: '/x' })
        port.errorReporter.captureMessage('note', 'warning')
        await port.errorReporter.flush(10)

        expect(reporter.captureException).toHaveBeenCalledOnce()
        expect(reporter.captureException).toHaveBeenCalledWith(new Error('late'), { route: '/x' })
        expect(reporter.captureMessage).toHaveBeenCalledWith('note', 'warning', undefined)
        expect(reporter.flush).toHaveBeenCalledWith(10)
    })
})
