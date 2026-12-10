// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { PluginOption } from 'vite'

import workerConfig from '../../../../vite.sw.config'
import { BROWSER_TARGETS } from '../../../../vite.targets'

// The service worker is a Vite build of its own (vite.sw.config.ts): the browser floor of the
// app, and the release mark of the app build (vite.build-timestamp.ts, `worker-build-timestamp`).

const names = (plugins: PluginOption[] | undefined): string[] =>
    (plugins ?? [])
        .flat()
        .flatMap((plugin) =>
            plugin !== null && typeof plugin === 'object' && 'name' in plugin ? [plugin.name] : [],
        )

describe('the service worker build', () => {
    it('builds for BROWSER_TARGETS', () => {
        expect(workerConfig.build?.target).toBe(BROWSER_TARGETS)
    })

    it('defines BUILD_TIMESTAMP through the worker plugin', () => {
        expect(names(workerConfig.plugins)).toContain('worker-build-timestamp')
    })
})
