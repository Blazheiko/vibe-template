// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import {
    contrastRatio,
    hexToRgb,
    paletteOf,
    readPalettes,
    resolveToken,
    type Tokens,
} from '../../vite.palette'

/**
 * WCAG 2 contrast of every drawn palette in both modes, from the tokens of styles.css (and of
 * the `themes` module).
 * Text pairs need 4.5:1, borders and the focus ring 3:1. A palette that fails is corrected in
 * styles.css; for the default one also run palette-consistency.spec.ts and `make pwa-images`.
 */

const palettes = readPalettes()
/** The palettes the stylesheets draw: the default one, and those of the `themes` module. */
const COLOR_THEMES = palettes.drawn
const tokensOf = (mode: 'light' | 'dark', theme: (typeof COLOR_THEMES)[number]): Tokens =>
    paletteOf(palettes[mode], theme)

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
    // The keyboard focus on every surface, and the text of a hovered control on
    // the neutral fill (--surface-2, the header's Back button).
    ...SURFACES.map((bg): Pair => ({ fg: '--focus-ring', bg, min: 3, role: 'focus ring' })),
    { fg: '--text-primary', bg: '--surface-2', min: 4.5, role: 'hovered control' },
    { fg: '--text-secondary', bg: '--surface-2', min: 4.5, role: 'hovered control, secondary' },
    // Review fix: error text (field errors, form errors) on every surface.
    ...SURFACES.map((bg): Pair => ({ fg: '--danger-text', bg, min: 4.5, role: 'error text' })),
    // A warning as text (.status-warning) on every surface.
    ...SURFACES.map((bg): Pair => ({ fg: '--warning-text', bg, min: 4.5, role: 'warning text' })),
]

/** A translucent token (`rgba(r, g, b, a)`) laid over an opaque `#rrggbb` one: what is seen. */
const composite = (rgba: string, under: string): string => {
    const match = /^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([\d.]+)\s*\)$/.exec(rgba)
    if (!match) throw new Error(`not an rgba() colour: ${rgba}`)
    const alpha = Number(match[4])
    const base = hexToRgb(under)
    return `#${[1, 2, 3]
        .map((i, k) => Math.round(Number(match[i]) * alpha + base[k]! * (1 - alpha)))
        .map((c) => c.toString(16).padStart(2, '0'))
        .join('')}`
}

interface LayeredPair {
    readonly fg: string
    /** A translucent fill … */
    readonly fill: string
    /** … over this opaque surface. */
    readonly under: string
    readonly role: string
}

// feat-306 (review item 7): a hovered link or ghost button, the current menu item and the error
// and warning boxes put a translucent fill under their text. The pair is the text on what is
// seen, the fill composited over the surface it lies on.
const LAYERED: readonly LayeredPair[] = [
    ...(['--surface-0', '--surface-1'] as const).flatMap((under): LayeredPair[] => [
        { fg: '--accent-text', fill: '--accent-light', under, role: 'hover / current item' },
        { fg: '--danger-text', fill: '--danger-bg', under, role: 'error box' },
    ]),
]

const cases = (['light', 'dark'] as const).flatMap((mode) =>
    COLOR_THEMES.flatMap((theme) => PAIRS.map((pair) => ({ mode, theme, ...pair }))),
)

describe('contrast of every drawn palette x 2 modes (Р15)', () => {
    it.each(cases)('$mode $theme: $fg on $bg ($role) >= $min', ({ mode, theme, fg, bg, min }) => {
        const tokens: Tokens = tokensOf(mode, theme)
        const ratio = contrastRatio(resolveToken(tokens, fg), resolveToken(tokens, bg))
        expect(
            ratio,
            `${fg} ${resolveToken(tokens, fg)} on ${bg} ${resolveToken(tokens, bg)}`,
        ).toBeGreaterThanOrEqual(min)
    })

    it.each(
        (['light', 'dark'] as const).flatMap((mode) =>
            COLOR_THEMES.flatMap((theme) => LAYERED.map((pair) => ({ mode, theme, ...pair }))),
        ),
    )(
        '$mode $theme: $fg on $fill over $under ($role) >= 4.5',
        ({ mode, theme, fg, fill, under }) => {
            const tokens: Tokens = tokensOf(mode, theme)
            const seen = composite(resolveToken(tokens, fill), resolveToken(tokens, under))
            const ratio = contrastRatio(resolveToken(tokens, fg), seen)
            expect(ratio, `${fg} ${resolveToken(tokens, fg)} on ${seen}`).toBeGreaterThanOrEqual(
                4.5,
            )
        },
    )

    it('--on-accent is white in light mode and dark (#0d1620) in dark mode', () => {
        for (const theme of COLOR_THEMES) {
            expect(resolveToken(tokensOf('light', theme), '--on-accent')).toBe('#ffffff')
            expect(resolveToken(tokensOf('dark', theme), '--on-accent')).toBe('#0d1620')
        }
    })

    it('feat-295 (Р9): the old background names are aliases of the surfaces', () => {
        for (const mode of ['light', 'dark'] as const) {
            for (const theme of COLOR_THEMES) {
                const tokens = tokensOf(mode, theme)
                const surface = (name: string) => resolveToken(tokens, name)
                expect(surface('--bg-primary')).toBe(surface('--surface-0'))
                expect(surface('--bg-secondary')).toBe(surface('--surface-1'))
                expect(surface('--surface-color')).toBe(surface('--surface-1'))
            }
        }
    })

    // In dark mode --accent-color on the dark --accent-light fill was 3.8–4.4:1. In
    // light mode a palette may set a darker --accent-text of its own (ocean, whose --accent-hover
    // feeds the icons and the landing).
    it('--accent-text is --accent-hover or darker in light mode and --accent-hover in dark', () => {
        const luminance = (hex: string) => contrastRatio(hex, '#000000')
        for (const theme of COLOR_THEMES) {
            const light = tokensOf('light', theme)
            const dark = tokensOf('dark', theme)
            expect(luminance(resolveToken(light, '--accent-text'))).toBeLessThanOrEqual(
                luminance(resolveToken(light, '--accent-hover')),
            )
            expect(resolveToken(dark, '--accent-text')).toBe(resolveToken(dark, '--accent-hover'))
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
        ? [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]!).join('\n')
        : text
    return css.replace(/\/\*[\s\S]*?\*\//g, '')
}

/** Innermost rules (`selector { declarations }`) of a stylesheet, nesting flattened away. */
const rules = (css: string): { selector: string; body: string }[] =>
    [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
        selector: m[1]!.trim().replace(/\s+/g, ' '),
        body: m[2]!,
    }))

// --primary-color is an alias of --accent-color (styles.css :root).
const ACCENT_TEXT_COLOR = /(^|[\s;])color\s*:\s*var\(--(accent|primary)-color[,)]/

/**
 * Whether one part of a selector list applies in light mode: it does unless it sits under
 * `.dark-theme` (a `.dark-theme` inside `:not(…)` says the opposite).
 */
const appliesInLightMode = (part: string): boolean =>
    !part.replace(/:not\([^)]*\)/g, '').includes('.dark-theme')

/** The parts of a rule's selector list that apply in light mode. */
const lightParts = (selector: string): string[] =>
    selector
        .split(',')
        .map((part) => part.trim())
        .filter(appliesInLightMode)

const offendersOf = (test: (rule: { selector: string; body: string }) => boolean): string[] =>
    styleFiles(SRC).flatMap((path) =>
        rules(cssOf(path))
            .filter(test)
            .map(({ selector }) => `${path.slice(SRC.length)}: ${selector}`),
    )

describe('accent text keeps the contrast (Р15)', () => {
    it('resolveToken follows var() references and fallbacks', () => {
        const tokens = { '--a': 'var(--b)', '--b': '#ABCDEF', '--c': 'var(--missing, #112233)' }
        expect(resolveToken(tokens, '--a')).toBe('#abcdef')
        expect(resolveToken(tokens, '--c')).toBe('#112233')
        expect(() => resolveToken(tokens, '--missing')).toThrow()
    })

    it('a selector part applies in light mode unless it is under .dark-theme', () => {
        expect(appliesInLightMode(':not(.dark-theme) .x:hover')).toBe(true)
        expect(appliesInLightMode('.dark-theme .b:hover')).toBe(false)
        expect(lightParts('.a, .dark-theme .b:hover')).toEqual(['.a'])
        expect(lightParts('.dark-theme .a:hover, .dark-theme .b')).toEqual([])
    })

    // feat-306 (review item 9): not only on hover. Dark-only rules are fine: there the accent
    // reaches 4.5:1 on the plain surfaces.
    it('no rule that applies in light mode sets the text colour to --accent-color', () => {
        expect(
            offendersOf(
                ({ selector, body }) =>
                    ACCENT_TEXT_COLOR.test(body) && lightParts(selector).length > 0,
            ),
        ).toEqual([])
    })

    // feat-306 (review item 8): white on the dark mode's light accents is 2.9–3.4:1.
    it('no rule draws white text on an accent background (use --on-accent)', () => {
        const accentBackground =
            /(^|[\s;])background(-color)?\s*:[^;]*var\(--(accent|primary)-(color|hover)[,)]/
        const whiteText = /(^|[\s;])color\s*:\s*(white|#fff|#ffffff)\s*(;|$)/i
        expect(
            offendersOf(({ body }) => accentBackground.test(body) && whiteText.test(body)),
        ).toEqual([])
    })
})

describe('error text uses --danger-text (Р15)', () => {
    // Review fix: dark mode had literal reds instead of a dark --danger-text.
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

    // feat-306 (review item 9): --danger-color is a fill (buttons, badges); as text it is
    // 2.7:1 in dark mode.
    it('no rule sets the text colour to --danger-color', () => {
        expect(
            offendersOf(({ body }) => /(^|[\s;])color\s*:\s*var\(--danger-color[,)]/.test(body)),
        ).toEqual([])
    })
})

describe('the focus ring keeps 3:1 (Р15)', () => {
    const focusRules = (test: (body: string) => boolean): string[] =>
        offendersOf(({ selector, body }) => selector.includes(':focus') && test(body))

    // feat-309 (second review, item 3): an invalid field drew its focus ring in --danger-color,
    // 2.7:1 on the account card in dark mode. The ring is --focus-ring (the pairs above).
    it('no focus rule draws its ring (box-shadow or outline) in --danger-color', () => {
        expect(
            focusRules((body) =>
                /(^|[\s;])(box-shadow|outline(-color)?)\s*:[^;]*var\(--danger-color[,)]/.test(body),
            ),
        ).toEqual([])
    })

    it('the focused invalid field draws its ring in --focus-ring', () => {
        const css = cssOf(join(SRC, 'components/ui/ui-control.css'))
        const invalidFocus = rules(css).find(
            ({ selector }) => selector === ".ui-input[aria-invalid='true']:focus",
        )
        expect(invalidFocus?.body).toMatch(/box-shadow\s*:[^;]*var\(--focus-ring\)/)
    })
})
