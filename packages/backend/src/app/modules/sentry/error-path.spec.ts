import { afterEach, describe, expect, it, vi } from 'vitest'

// The whole path of an error in a project with the `sentry` module: a log record of the logger
// goes to the error-reporter port of the core, which hands it to the reporters registered by
// app/start/error-reporters.ts, the Sentry one among them, which calls @sentry/node with a
// scrubbed copy of the error.

const { captureExceptionMock } = vi.hoisted(() => ({ captureExceptionMock: vi.fn() }))
vi.mock('@sentry/node', () => ({
    init: vi.fn(),
    addEventProcessor: vi.fn(),
    captureException: captureExceptionMock,
    captureMessage: vi.fn(),
    flush: vi.fn().mockResolvedValue(true),
    withScope: vi.fn((callback: (scope: Record<string, () => void>) => void) => {
        callback({ setTag: vi.fn(), setUser: vi.fn(), setExtra: vi.fn() })
    }),
}))

const originalEnv = { ...process.env }
afterEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    for (const key of Object.keys(process.env)) {
        if (!(key in originalEnv)) delete process.env[key]
    }
    Object.assign(process.env, originalEnv)
})

describe('an error of the log reaches Sentry through the port', () => {
    it('logger → registered port → Sentry reporter → @sentry/node, scrubbed', async () => {
        process.env['SENTRY_DSN'] = 'https://example.com/1'
        process.env['SENTRY_ENABLED'] = 'true'
        const { sentryService } = await import('./sentry-service.js')
        sentryService.init()
        const { __loggerTestHooks } = await import('#vendor/utils/logger.js')

        const record = JSON.stringify({
            level: 50,
            msg: 'request failed',
            err: { type: 'Error', message: 'boom', stack: 'Error: boom\n    at here' },
        })
        // Before the reporters are registered, the record is only logged.
        __loggerTestHooks.reportStream.write(record)
        expect(captureExceptionMock).not.toHaveBeenCalled()

        await import('#app/start/error-reporters.js')
        __loggerTestHooks.reportStream.write(record)

        expect(captureExceptionMock).toHaveBeenCalledOnce()
        const captured: unknown = captureExceptionMock.mock.calls[0]?.[0]
        expect(captured).toBeInstanceOf(Error)
        expect((captured as Error).message).toBe('boom')
    })
})
