// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'

import appConfig from '../../vite.config'
import workerConfig from '../../vite.sw.config'

// feat-306: env.d.ts declares BUILD_TIMESTAMP a string. The page sends its value to the service
// worker and compares it with the worker's own (sw-manager.ts), and the worker names its cache
// with it, so both bundles must define the same type: a number in one of them never equals the
// string of the other.

const defined = (define: Record<string, unknown> | undefined): unknown =>
    JSON.parse(String(define?.BUILD_TIMESTAMP))

describe('BUILD_TIMESTAMP', () => {
    it.each([
        ['vite.config.ts', appConfig.define],
        ['vite.sw.config.ts', workerConfig.define],
    ])('%s defines it as a string of digits', (_file, define) => {
        const value = defined(define)
        expect(typeof value).toBe('string')
        expect(value).toMatch(/^\d+$/)
    })

    // feat-307: the app and the service worker are two `vite build` runs. The `build` script
    // sets BUILD_TIMESTAMP once, so both carry the same release mark.
    describe('from the environment', () => {
        afterEach(() => {
            vi.unstubAllEnvs()
            vi.resetModules()
        })

        const load = async () => {
            vi.resetModules()
            const [app, worker] = await Promise.all([
                import('../../vite.config'),
                import('../../vite.sw.config'),
            ])
            return [defined(app.default.define), defined(worker.default.define)]
        }

        it('both builds take the value of the environment', async () => {
            vi.stubEnv('BUILD_TIMESTAMP', '1764585600000')
            expect(await load()).toEqual(['1764585600000', '1764585600000'])
        })

        it('refuses a value that is not a string of digits', async () => {
            vi.stubEnv('BUILD_TIMESTAMP', 'yesterday')
            await expect(load()).rejects.toThrow(/BUILD_TIMESTAMP/)
        })
    })
})
