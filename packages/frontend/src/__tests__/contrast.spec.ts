// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { COLOR_THEMES } from 'shared/enums'

import { contrastRatio, readPalettes, resolveToken, type Tokens } from '../../vite.palette'

/**
 * feat-305 (Р15): WCAG 2 contrast of every palette in both modes, from the tokens of styles.css.
 * Text pairs need 4.5:1, borders and the focus ring 3:1. A palette that fails is corrected in
 * styles.css; for the default one also run palette-consistency.spec.ts and `make pwa-images`.
 */

const palettes = readPalettes()

interface Pair {
    readonly fg: string
    readonly bg: string
    readonly min: number
    readonly role: string
}

const BACKGROUNDS = ['--bg-primary', '--bg-secondary'] as const
const SURFACES = ['--surface-0', '--surface-1', '--surface-2'] as const

const PAIRS: readonly Pair[] = [
    { fg: '--on-accent', bg: '--accent-color', min: 4.5, role: 'primary button' },
    { fg: '--on-accent', bg: '--accent-hover', min: 4.5, role: 'primary button, hover' },
    ...BACKGROUNDS.flatMap((bg): Pair[] => [
        // Links and outline buttons keep --accent-text on hover too (the hover adds an
        // underline or a background), so one pair covers rest and hover.
        { fg: '--accent-text', bg, min: 4.5, role: 'link / outline button, rest and hover' },
        { fg: '--text-primary', bg, min: 4.5, role: 'body text' },
        { fg: '--text-secondary', bg, min: 4.5, role: 'secondary text' },
        // The outline-button border and the focused-field border.
        { fg: '--accent-color', bg, min: 3, role: 'outline border / focused field' },
    ]),
    // feat-295 (Р9): the keyboard focus on every surface, and the text of a hovered control on
    // the neutral fill (--surface-2, the header's Back button).
    ...SURFACES.map((bg): Pair => ({ fg: '--focus-ring', bg, min: 3, role: 'focus ring' })),
    { fg: '--text-primary', bg: '--surface-2', min: 4.5, role: 'hovered control' },
    { fg: '--text-secondary', bg: '--surface-2', min: 4.5, role: 'hovered control, secondary' },
    // Review fix (feat-299): error text (field errors, form errors) on every surface.
    ...SURFACES.map((bg): Pair => ({ fg: '--danger-text', bg, min: 4.5, role: 'error text' })),
]

const cases = (['light', 'dark'] as const).flatMap((mode) =>
    COLOR_THEMES.flatMap((theme) => PAIRS.map((pair) => ({ mode, theme, ...pair }))),
)

describe('contrast of 6 palettes x 2 modes (Р15)', () => {
    it.each(cases)('$mode $theme: $fg on $bg ($role) >= $min', ({ mode, theme, fg, bg, min }) => {
        const tokens: Tokens = palettes[mode][theme]
        const ratio = contrastRatio(resolveToken(tokens, fg), resolveToken(tokens, bg))
        expect(
            ratio,
            `${fg} ${resolveToken(tokens, fg)} on ${bg} ${resolveToken(tokens, bg)}`,
        ).toBeGreaterThanOrEqual(min)
    })

    it('--on-accent is white in light mode and dark (#0d1620) in dark mode', () => {
        for (const theme of COLOR_THEMES) {
            expect(resolveToken(palettes.light[theme], '--on-accent')).toBe('#ffffff')
            expect(resolveToken(palettes.dark[theme], '--on-accent')).toBe('#0d1620')
        }
    })

    it('feat-295 (Р9): the old background names are aliases of the surfaces', () => {
        for (const mode of ['light', 'dark'] as const) {
            for (const theme of COLOR_THEMES) {
                const tokens = palettes[mode][theme]
                const surface = (name: string) => resolveToken(tokens, name)
                expect(surface('--bg-primary')).toBe(surface('--surface-0'))
                expect(surface('--bg-secondary')).toBe(surface('--surface-1'))
                expect(surface('--surface-color')).toBe(surface('--surface-1'))
            }
        }
    })

    it('--accent-text is --accent-hover in light mode and --accent-color in dark mode', () => {
        for (const theme of COLOR_THEMES) {
            const light = palettes.light[theme]
            const dark = palettes.dark[theme]
            expect(resolveToken(light, '--accent-text')).toBe(resolveToken(light, '--accent-hover'))
            expect(resolveToken(dark, '--accent-text')).toBe(resolveToken(dark, '--accent-color'))
        }
    })
})

const SRC = fileURLToPath(new URL('../', import.meta.url))

const styleFiles = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) return name === '__tests__' ? [] : styleFiles(path)
        return /\.(css|vue)$/.test(name) ? [path] : []
    })

/** The CSS of a file: a stylesheet as is, a component's `<style>` blocks; comments removed. */
const cssOf = (path: string): string => {
    const text = readFileSync(path, 'utf8')
    const css = path.endsWith('.vue')
        ? [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n')
        : text
    return css.replace(/\/\*[\s\S]*?\*\//g, '')
}

/** Innermost rules (`selector { declarations }`) of a stylesheet, nesting flattened away. */
const rules = (css: string): { selector: string; body: string }[] =>
    [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
        selector: m[1].trim().replace(/\s+/g, ' '),
        body: m[2],
    }))

// --primary-color is an alias of --accent-color (styles.css :root).
const ACCENT_TEXT_COLOR = /(^|[\s;])color\s*:\s*var\(--(accent|primary)-color[,)]/

describe('hover keeps the contrast (Р15)', () => {
    it('resolveToken follows var() references and fallbacks', () => {
        const tokens = { '--a': 'var(--b)', '--b': '#ABCDEF', '--c': 'var(--missing, #112233)' }
        expect(resolveToken(tokens, '--a')).toBe('#abcdef')
        expect(resolveToken(tokens, '--c')).toBe('#112233')
        expect(() => resolveToken(tokens, '--missing')).toThrow()
    })

    it('no light-mode :hover rule sets the text colour to --accent-color', () => {
        const offenders = styleFiles(SRC).flatMap((path) =>
            rules(cssOf(path))
                .filter(
                    ({ selector, body }) =>
                        selector.includes(':hover') && ACCENT_TEXT_COLOR.test(body),
                )
                // Rules that apply only in dark mode are fine: there --accent-text is --accent-color.
                .filter(({ selector }) =>
                    selector.split(',').some((part) => !part.includes('.dark-theme')),
                )
                .map(({ selector }) => `${path.slice(SRC.length)}: ${selector}`),
        )
        expect(offenders).toEqual([])
    })
})

describe('error text uses --danger-text (Р15)', () => {
    // Review fix (feat-299): dark mode had literal reds instead of a dark --danger-text.
    it('no dark-mode rule sets an error colour of its own', () => {
        const offenders = styleFiles(SRC).flatMap((path) =>
            rules(cssOf(path))
                .filter(({ selector }) => selector.includes('.dark-theme'))
                .filter(({ selector }) => /error|has-error/.test(selector))
                .filter(({ body }) => /(^|[\s;])color\s*:\s*#/.test(body))
                .map(({ selector }) => `${path.slice(SRC.length)}: ${selector}`),
        )
        expect(offenders).toEqual([])
    })
})
