import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import type { App } from 'vue'
import type { Router } from 'vue-router'
import { at } from '../../__tests__/at'

// feat-280: the SDK is a dynamic import behind the facade. These pin when it is loaded and what
// happens to the calls made while it loads.

const sdk = vi.hoisted(() => ({
    /** How many times the module was imported (the factory runs once per import). */
    imports: 0,
    /** How many times the Replay module was imported (feat-291). */
    replayImports: 0,
    /** Set by a test: the import throws (a chunk that does not load). */
    failImport: false,
    /** Set by a test: runs while the module is being imported. */
    duringImport: null as (() => void) | null,
    scope: { setTag: vi.fn(), setExtra: vi.fn() },
    init: vi.fn(),
    captureException: vi.fn(),
    captureMessage: vi.fn(),
    setUser: vi.fn(),
    flush: vi.fn().mockResolvedValue(true),
    withScope: vi.fn(),
    browserTracingIntegration: vi.fn(() => ({ name: 'browserTracingIntegration' })),
    replayIntegration: vi.fn(() => ({ name: 'replayIntegration' })),
    addEventProcessor: vi.fn(),
}))

const app = {} as App
const router = {
    currentRoute: ref({ path: '/', fullPath: '/', name: 'Home' }),
} as unknown as Router

async function load(enabled: boolean) {
    // doMock, not mock: a fresh factory per test, so `failImport` and `duringImport` apply.
    vi.doMock('@sentry/vue', () => {
        sdk.imports += 1
        sdk.duringImport?.()
        if (sdk.failImport) throw new Error('Failed to fetch dynamically imported module')
        sdk.withScope.mockImplementation((callback: (scope: typeof sdk.scope) => unknown) =>
            callback(sdk.scope),
        )
        return sdk
    })
    // feat-291: Session Replay is a module of its own; count its imports.
    vi.doMock('@/utils/sentry-replay', () => {
        sdk.replayImports += 1
        return { replayIntegration: sdk.replayIntegration }
    })
    vi.stubEnv('VITE_SENTRY_DSN', enabled ? 'https://example.invalid/1' : '')
    vi.stubEnv('VITE_SENTRY_ENABLED', 'true')
    return import('@/utils/sentry-service')
}

describe('lazy Sentry SDK', () => {
    beforeEach(() => {
        vi.resetModules()
        vi.clearAllMocks()
        sdk.imports = 0
        sdk.replayImports = 0
        sdk.failImport = false
        sdk.duringImport = null
    })

    afterEach(() => {
        vi.unstubAllEnvs()
    })

    it('never imports the SDK when Sentry is off, and keeps nothing', async () => {
        const { sentryService } = await load(false)
        sentryService.captureException(new Error('before'))

        await sentryService.init(app, router)
        sentryService.captureException(new Error('after'))

        expect(sdk.imports).toBe(0)
        expect(sdk.captureException).not.toHaveBeenCalled()
        expect(sentryService.isEnabled()).toBe(false)
    })

    it('keeps the calls made before the SDK is up and replays them in order', async () => {
        const { sentryService } = await load(true)
        const first = new Error('first')
        sentryService.setUser({ id: '7' })
        sentryService.captureException(first, { tags: { source: 'boot' } })
        sentryService.captureMessage('hello', 'warning')
        expect(sdk.imports).toBe(0)

        await sentryService.init(app, router)

        expect(sdk.imports).toBe(1)
        expect(sdk.init).toHaveBeenCalledOnce()
        expect(sdk.setUser).toHaveBeenCalledWith({ id: '7' })
        expect(sdk.captureException).toHaveBeenCalledWith(first)
        expect(sdk.scope.setTag).toHaveBeenCalledWith('source', 'boot')
        expect(sdk.captureMessage).toHaveBeenCalledWith('hello', 'warning')
        expect(at(sdk.setUser.mock.invocationCallOrder, 0, 'setUser call')).toBeLessThan(
            at(sdk.captureException.mock.invocationCallOrder, 0, 'captureException call'),
        )
    })

    it('keeps at most PENDING_LIMIT calls, dropping the oldest', async () => {
        const { sentryService, PENDING_LIMIT } = await load(true)
        for (let index = 0; index < PENDING_LIMIT + 10; index += 1) {
            sentryService.captureException(new Error(`e${String(index)}`))
        }

        await sentryService.init(app, router)

        expect(sdk.captureException).toHaveBeenCalledTimes(PENDING_LIMIT)
        expect(at(sdk.captureException.mock.calls, 0, 'captureException call')[0]).toEqual(
            new Error('e10'),
        )
    })

    it('catches window errors and rejections while the SDK loads', async () => {
        const { sentryService } = await load(true)
        const early = new Error('early')
        sdk.duringImport = () => {
            window.dispatchEvent(new ErrorEvent('error', { error: early }))
            const rejection = new Event('unhandledrejection') as PromiseRejectionEvent
            Object.defineProperty(rejection, 'reason', { value: 'rejected' })
            window.dispatchEvent(rejection)
        }

        const removed = vi.spyOn(window, 'removeEventListener')

        await sentryService.init(app, router)

        expect(sdk.captureException.mock.calls.map(([err]) => err)).toEqual([early, 'rejected'])
        // The listeners are gone once the SDK is up: its own handlers take over.
        expect(removed.mock.calls.map(([type]) => type)).toEqual(
            expect.arrayContaining(['error', 'unhandledrejection']),
        )
        removed.mockRestore()
    })

    it('turns Sentry off when the SDK does not load, and does not throw', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
        const { sentryService } = await load(true)
        sdk.failImport = true
        sentryService.captureException(new Error('waiting'))

        await expect(sentryService.init(app, router)).resolves.toBeUndefined()
        sentryService.captureException(new Error('after'))

        expect(sentryService.isEnabled()).toBe(false)
        expect(sdk.captureException).not.toHaveBeenCalled()
        expect(warn).toHaveBeenCalledOnce()
        warn.mockRestore()
    })

    // feat-291: the Replay code is a chunk of its own, loaded only when Replay is on.
    it('does not load Session Replay with both replay sample rates at zero', async () => {
        vi.stubEnv('VITE_SENTRY_REPLAYS_SESSION_SAMPLE_RATE', '0')
        vi.stubEnv('VITE_SENTRY_REPLAYS_ON_ERROR_SAMPLE_RATE', '0')
        const { sentryService } = await load(true)
        await sentryService.init(app, router)

        expect(sentryService.isEnabled()).toBe(true)
        expect(sdk.replayImports).toBe(0)
        expect(sdk.replayIntegration).not.toHaveBeenCalled()
    })

    it('loads Session Replay with the SDK when a replay rate is above zero', async () => {
        vi.stubEnv('VITE_SENTRY_REPLAYS_SESSION_SAMPLE_RATE', '0')
        vi.stubEnv('VITE_SENTRY_REPLAYS_ON_ERROR_SAMPLE_RATE', '1')
        const { sentryService } = await load(true)
        await sentryService.init(app, router)

        expect(sdk.replayImports).toBe(1)
        expect(sdk.replayIntegration).toHaveBeenCalledOnce()
        const options = sdk.init.mock.lastCall?.[0] as {
            integrations: (defaults: unknown[]) => { name: string }[]
        }
        expect(options.integrations([]).map((item) => item.name)).toContain('replayIntegration')
    })

    // feat-291: a second init while the first loads waits for it: one load, one Sentry.init.
    it('starts Sentry once when init is called again while it loads', async () => {
        const { sentryService } = await load(true)
        const first = sentryService.init(app, router)
        const second = sentryService.init(app, router)
        expect(second).toBe(first)
        await first

        expect(sdk.init).toHaveBeenCalledOnce()
        expect(sentryService.isEnabled()).toBe(true)
    })
})
