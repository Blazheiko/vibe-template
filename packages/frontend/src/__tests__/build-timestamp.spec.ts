// @vitest-environment node
// @vitest-environment node
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ConfigEnv, Plugin, UserConfig } from 'vite'
import { describe, expect, it, vi } from 'vitest'

import appConfig from '../../vite.config'
import workerConfig from '../../vite.sw.config'
import { buildMeta } from '../../vite.build-meta'
import { buildTimestamp, workerBuildTimestamp } from '../../vite.build-timestamp'

// feat-306: env.d.ts declares BUILD_TIMESTAMP a string. The page sends its value to the service
// worker and compares it with the worker's own (sw-manager.ts), and the worker names its cache
// with it, so both bundles must define the same type: a number in one of them never equals the
// string of the other.
// feat-307: one release mark for both. The app build takes BUILD_TIMESTAMP (a millisecond epoch)
// or the time of the build and writes it to build-meta.json; the worker build reads it there.

const BUILD: ConfigEnv = { command: 'build', mode: 'production' }
const SERVE: ConfigEnv = { command: 'serve', mode: 'development' }

/** What the plugin's `config` hook defines, parsed. */
const defined = (plugin: Plugin, env: ConfigEnv): unknown => {
    const hook = plugin.config
    if (typeof hook !== 'function') throw new Error(`${plugin.name}: no config hook`)
    const config = hook.call({} as never, {}, env) as UserConfig
    return JSON.parse(String(config.define?.BUILD_TIMESTAMP))
}

const pluginNamed = (plugins: unknown, name: string): Plugin => {
    const found = [plugins]
        .flat(3)
        .find((plugin): plugin is Plugin => (plugin as Plugin | null)?.name === name)
    if (found === undefined) throw new Error(`no plugin ${name}`)
    return found
}

/** A dist/ with the build-meta.json of an app build. */
const distWith = (meta: unknown): string => {
    const dir = mkdtempSync(join(tmpdir(), 'build-meta-'))
    writeFileSync(join(dir, 'build-meta.json'), JSON.stringify(meta))
    return dir
}

describe('BUILD_TIMESTAMP of the app', () => {
    it('vite.config.ts defines it through the build-timestamp plugin', () => {
        expect(defined(pluginNamed(appConfig.plugins, 'build-timestamp'), BUILD)).toMatch(
            /^\d{13}$/,
        )
    })

    it('a build takes the millisecond epoch of the environment', () => {
        const plugin = buildTimestamp({ env: { BUILD_TIMESTAMP: '1764585600000' } })
        expect(defined(plugin, BUILD)).toBe('1764585600000')
    })

    it('a build without one takes the time of the build', () => {
        vi.useFakeTimers({ now: 1764585600123 })
        try {
            expect(defined(buildTimestamp({ env: {} }), BUILD)).toBe('1764585600123')
            expect(defined(buildTimestamp({ env: { BUILD_TIMESTAMP: '' } }), BUILD)).toBe(
                '1764585600123',
            )
        } finally {
            vi.useRealTimers()
        }
    })

    it.each([
        ['seconds', '1764585600', /seconds.*milliseconds/],
        ['not a number', 'yesterday', /millisecond epoch/],
        ['too long', '17645856000000', /millisecond epoch/],
    ])('a build refuses %s', (_case, value, message) => {
        const plugin = buildTimestamp({ env: { BUILD_TIMESTAMP: value } })
        expect(() => defined(plugin, BUILD)).toThrow(message)
    })

    it('the dev server and vitest only warn about a stray value and use the time', () => {
        const warn = vi.fn()
        const plugin = buildTimestamp({ env: { BUILD_TIMESTAMP: '1764585600' }, warn })
        expect(defined(plugin, SERVE)).toMatch(/^\d{13}$/)
        expect(warn).toHaveBeenCalledWith(expect.stringMatching(/BUILD_TIMESTAMP/))
    })

    it('build-meta.json carries the mark of the build', () => {
        const emitFile = vi.fn()
        const plugin = buildMeta()
        const configResolved = plugin.configResolved as (config: unknown) => void
        configResolved({ env: {}, define: { BUILD_TIMESTAMP: '"1764585600000"' } })
        ;(plugin.generateBundle as (this: unknown) => void).call({ emitFile })
        const source = (emitFile.mock.calls[0]?.[0] as { source: string }).source
        expect(JSON.parse(source)).toMatchObject({ buildTimestamp: '1764585600000' })
    })
})

describe('BUILD_TIMESTAMP of the service worker', () => {
    it('vite.sw.config.ts defines it through the worker plugin', () => {
        expect(pluginNamed(workerConfig.plugins, 'worker-build-timestamp')).toBeDefined()
    })

    it('a build takes the mark of the app build in build-meta.json', () => {
        const outDir = distWith({ apiPathPrefix: 'api', buildTimestamp: '1764585600000' })
        expect(defined(workerBuildTimestamp({ outDir }), BUILD)).toBe('1764585600000')
    })

    it('a build without an app build before it stops with a clear message', () => {
        const outDir = mkdtempSync(join(tmpdir(), 'build-meta-'))
        expect(() => defined(workerBuildTimestamp({ outDir }), BUILD)).toThrow(
            /build the app first/,
        )
    })

    // feat-325: a build-meta.json that is not a JSON object stops the build with the same clear
    // message, not with a TypeError or a SyntaxError of the parser.
    it.each(['null', '42', '{not json', '[]'])(
        'a build-meta.json of %s stops the build with a clear message',
        (raw) => {
            const outDir = mkdtempSync(join(tmpdir(), 'build-meta-'))
            writeFileSync(join(outDir, 'build-meta.json'), raw)
            let thrown: unknown
            try {
                defined(workerBuildTimestamp({ outDir }), BUILD)
            } catch (error) {
                thrown = error
            }
            expect(thrown).toBeInstanceOf(Error)
            expect(thrown).not.toBeInstanceOf(TypeError)
            expect(thrown).not.toBeInstanceOf(SyntaxError)
            expect((thrown as Error).message).toMatch(/no buildTimestamp.*build the app first/)
        },
    )

    it('a build refuses a mark that is no millisecond epoch', () => {
        const outDir = distWith({ buildTimestamp: '1764585600' })
        expect(() => defined(workerBuildTimestamp({ outDir }), BUILD)).toThrow(/milliseconds/)
    })

    it('outside a build it needs no app build', () => {
        const outDir = mkdtempSync(join(tmpdir(), 'build-meta-'))
        expect(defined(workerBuildTimestamp({ outDir }), SERVE)).toMatch(/^\d{13}$/)
    })
})
