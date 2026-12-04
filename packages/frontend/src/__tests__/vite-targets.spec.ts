// @vitest-environment node
// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import type * as Vite from 'vite'

import appConfig from '../../vite.config'
import workerConfig from '../../vite.sw.config'
import { BROWSER_TARGETS } from '../../vite.targets'

// feat-307: the app, the service worker and /theme-boot.js are three separate Vite builds; they
// share one browser floor (the Vite 6 default, kept until a supported-browser list is agreed).

describe('BROWSER_TARGETS', () => {
    it.each([
        ['vite.config.ts', appConfig.build?.target],
        ['vite.sw.config.ts', workerConfig.build?.target],
    ])('%s builds for it', (_file, target) => {
        expect(target).toBe(BROWSER_TARGETS)
    })

    describe('theme-boot.js', () => {
        afterEach(() => {
            vi.doUnmock('vite')
            vi.resetModules()
        })

        it('builds for it', async () => {
            const build = vi.fn(() => {
                throw new Error('stop: the options are all this test needs')
            })
            vi.resetModules()
            vi.doMock('vite', async (importOriginal) => ({
                ...(await importOriginal<typeof Vite>()),
                build,
            }))
            const { buildThemeBootModule } = await import('../../vite.theme-boot')
            const targets = await import('../../vite.targets')

            await expect(buildThemeBootModule()).rejects.toThrow('stop')
            expect(build).toHaveBeenCalledWith(
                expect.objectContaining({
                    build: expect.objectContaining({ target: targets.BROWSER_TARGETS }),
                }),
            )
        })
    })
})
