// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { ConfigEnv, UserConfig } from 'vite'

import { sharedSource } from '../../vite.shared-source'

// The dev server and Vitest read `shared` from its src/, so neither needs `pnpm build:shared`
// after a change there; `vite build` reads dist/ (the bundle graph proves what the app ships).
const conditionsFor = (env: Pick<ConfigEnv, 'command' | 'mode'>): string[] | undefined => {
    const config: UserConfig = {}
    const hook = sharedSource().config as (config: UserConfig, env: ConfigEnv) => void
    hook(config, { ...env, isSsrBuild: false, isPreview: false })
    return config.resolve?.conditions
}

describe('sharedSource', () => {
    it.each(['development', 'test'])(
        'reads shared/src in serve mode %s (dev server, Vitest)',
        (mode) => {
            expect(conditionsFor({ command: 'serve', mode })?.[0]).toBe('shared-source')
        },
    )

    it('leaves vite build on dist/', () => {
        expect(conditionsFor({ command: 'build', mode: 'production' })).toBeUndefined()
    })
})
