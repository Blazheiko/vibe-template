// @vitest-environment node
import { runInNewContext } from 'node:vm'
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'

import { readPalettes } from '../../vite.palette'
import { buildThemeBoot, buildThemeBootModule } from '../../vite.theme-boot'

/** A drawn palette, the last one: `rose` with the `themes` module, the default one without. */
const { drawn } = readPalettes()
const SAVED = drawn[drawn.length - 1] ?? 'ocean'

// /theme-boot.js is a classic script (no module syntax), so it runs in <head>
// before the stylesheet; built from src/theme-boot.ts, it stays a few hundred bytes.

/** A page with this localStorage, as far as the script can see it. */
function page(storage: Record<string, string>) {
    const classes = new Set<string>()
    const attributes = new Map([['data-theme', 'ocean']])
    const style: Record<string, string> = {}
    const documentElement = {
        classList: { add: (name: string) => classes.add(name) },
        setAttribute: (name: string, value: string) => attributes.set(name, value),
        style,
    }
    const context = {
        document: { documentElement },
        window: {},
        localStorage: { getItem: (key: string) => storage[key] ?? null },
    }
    return {
        context,
        frame: () => ({
            theme: attributes.get('data-theme'),
            dark: classes.has('dark-theme'),
            fontSize: style.fontSize,
        }),
    }
}

describe('buildThemeBoot', () => {
    it('builds a small classic script that applies the saved preferences', async () => {
        const code = await buildThemeBoot()

        expect(code).not.toMatch(/^\s*(import|export)\b/m)
        expect(gzipSync(code).length).toBeLessThan(700)

        const saved = page({
            'prefs:current': '7',
            'prefs:7': JSON.stringify({ theme: 'dark', colorTheme: SAVED, fontSize: 18 }),
        })
        runInNewContext(code, saved.context)
        expect(saved.frame()).toEqual({ theme: SAVED, dark: true, fontSize: '18px' })

        const empty = page({})
        runInNewContext(code, empty.context)
        expect(empty.frame()).toEqual({ theme: 'ocean', dark: false, fontSize: undefined })
    })

    // The dev server builds it again when one of these changes (vite-dev-cache.spec.ts).
    it('names the files it is made from', async () => {
        const { inputs } = await buildThemeBootModule({ sharedSource: true })
        const ends = (suffix: string) => inputs.some((file) => file.endsWith(suffix))
        expect(ends('/src/theme-boot.ts')).toBe(true)
        expect(ends('/src/utils/preference-keys.ts')).toBe(true)
        expect(ends('/shared/src/enums/preferences.ts')).toBe(true)
        expect(inputs.every((file) => !file.startsWith('\0'))).toBe(true)
    })
})
