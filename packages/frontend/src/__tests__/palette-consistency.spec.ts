// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DEFAULT_COLOR_THEME } from 'shared/enums'

import { contrastRatio, hexToRgb, paletteOf, readPalettes } from '../../vite.palette'

/**
 * Files that cannot import shared or styles.css repeat colours of the default
 * palette. Each repeated colour has a role, and this test checks it against styles.css, so a
 * palette change that misses one of these files fails here. After fixing the SVG sources run
 * `make pwa-images` (scripts/generate-pwa-images.mjs); pwa-images.spec.ts checks the PNGs.
 */

const { drawn, light, dark } = readPalettes()
const lightPalette = paletteOf(light, DEFAULT_COLOR_THEME)
const darkPalette = paletteOf(dark, DEFAULT_COLOR_THEME)

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8')
const FRONTEND = '../../'
const LANDING = '../../../landing/'
const DOCS = '../../../../documentation/'

const hex = (value: string | undefined): string => (value ?? '(missing)').toLowerCase()

/** The colours of the `<stop>`s of the first gradient of an SVG, in order. */
const gradientStops = (svg: string): string[] =>
    [...svg.matchAll(/<stop[^>]*stop-color="([^"]+)"/g)].map((match) => hex(match[1]))

/** The custom properties of the first rule whose selector is `selector` inside `css`. */
const ruleTokens = (css: string, selector: string): Record<string, string> => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const body = new RegExp(`(?:^|[}\\s])${escaped}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? ''
    return Object.fromEntries(
        [...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1]!, hex(m[2]!.trim())]),
    )
}

const rootTokens = (css: string): Record<string, string> => ruleTokens(css, ':root')

/** The `r, g, b` of an `rgba(…)` value, as `#rrggbb`'s numbers. */
const rgbOf = (value: string | undefined): number[] =>
    (/rgba?\(([^)]*)\)/.exec(value ?? '')?.[1] ?? '')
        .split(',')
        .slice(0, 3)
        .map((part) => Number(part.trim()))

/** The `#rrggbb` colours of a value (a gradient), in order. */
const hexes = (value: string | undefined): string[] =>
    [...(value ?? '').matchAll(/#[0-9a-f]{6}/gi)].map((match) => hex(match[0]))

describe('light accents (Р15)', () => {
    // Every drawn palette x 2 modes contrast test is contrast.spec.ts.
    it.each(drawn.filter((theme) => ['ocean', 'mint', 'rose', 'sunset'].includes(theme)))(
        'white text on the %s --accent-color reaches 4.5:1',
        (theme) => {
            const ratio = contrastRatio('#ffffff', paletteOf(light, theme)['--accent-color']!)
            expect(ratio).toBeGreaterThanOrEqual(4.5)
        },
    )

    // A palette of the `themes` module comes after styles.css and sets the dark page tint again.
    it('every drawn palette has the dark page tint of styles.css', () => {
        const tints = drawn.map((theme) => [theme, paletteOf(dark, theme)['--surface-0']])
        expect(tints).toEqual(drawn.map((theme) => [theme, darkPalette['--surface-0']]))
    })

    it('contrastRatio matches known WCAG values', () => {
        expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 5)
        expect(contrastRatio('#4e7fa8', '#ffffff')).toBeCloseTo(4.26, 2)
    })
})

describe('files that repeat colours of the default palette', () => {
    const accent = lightPalette['--accent-color']!
    const accentHover = lightPalette['--accent-hover']
    const background = lightPalette['--bg-primary']
    const darkAccent = darkPalette['--accent-color']!

    it('browserconfig.xml: TileColor is --accent-color', () => {
        const xml = read(`${FRONTEND}public/browserconfig.xml`)
        expect(hex(/<TileColor>([^<]+)<\/TileColor>/.exec(xml)?.[1])).toBe(accent)
    })

    it('landing index.html: theme-color is --accent-color', () => {
        const html = read(`${LANDING}index.html`)
        expect(hex(/<meta name="theme-color" content="([^"]+)"/.exec(html)?.[1])).toBe(accent)
    })

    it('landing tokens.css: --color-primary is --accent-hover (light) and --accent-color (dark), --color-bg is --bg-primary', () => {
        const css = read(`${LANDING}src/styles/tokens.css`)
        const [lightPart, darkPart = ''] = css.split('@media (prefers-color-scheme: dark)')
        const lightTokens = rootTokens(lightPart!)
        expect(lightTokens['--color-primary']).toBe(accentHover)
        expect(lightTokens['--color-bg']).toBe(background)
        expect(rootTokens(darkPart)['--color-primary']).toBe(darkAccent)
    })

    it.each([
        `${FRONTEND}public/favicon.svg`,
        `${FRONTEND}public/icons/icon.svg`,
        `${FRONTEND}public/icons/icon-maskable.svg`,
        `${FRONTEND}public/splash/splash.svg`,
        `${LANDING}public/favicon.svg`,
    ])('%s: the gradient runs from the dark --accent-color to --accent-hover', (path) => {
        expect(gradientStops(read(path))).toEqual([darkAccent, accentHover])
    })

    // The documentation site uses the default palette as its brand colours.
    it('documentation custom.css: the VitePress brand colours are the default palette', () => {
        const css = read(`${DOCS}.vitepress/theme/custom.css`)
        const lightDocs = ruleTokens(css, ':root')
        const darkDocs = ruleTokens(css, '.dark')
        const darkHover = darkPalette['--accent-hover']
        expect({
            light: [lightDocs['--vp-c-brand-1'], lightDocs['--vp-c-brand-2']],
            lightBrand3: lightDocs['--vp-c-brand-3'],
            lightSoft: rgbOf(lightDocs['--vp-c-brand-soft']),
            lightBackground: lightDocs['--vp-c-bg-alt'],
            lightHero: hexes(lightDocs['--vp-home-hero-name-background']),
            dark: [darkDocs['--vp-c-brand-1'], darkDocs['--vp-c-brand-2']],
            darkBrand3: darkDocs['--vp-c-brand-3'],
            darkSoft: rgbOf(darkDocs['--vp-c-brand-soft']),
            darkHeroStart: hexes(darkDocs['--vp-home-hero-name-background'])[0],
        }).toEqual({
            light: [accentHover, accent],
            lightBrand3: darkAccent,
            lightSoft: hexToRgb(accent),
            lightBackground: lightPalette['--surface-0'],
            lightHero: [accentHover, darkAccent],
            dark: [darkHover, darkAccent],
            darkBrand3: accent,
            darkSoft: hexToRgb(darkAccent),
            darkHeroStart: darkAccent,
        })
    })

    it('splash.svg: the mark on the white tile is --accent-color', () => {
        const svg = read(`${FRONTEND}public/splash/splash.svg`)
        const strokes = [...svg.matchAll(/stroke="(#[0-9a-fA-F]{6})"/g)].map((m) => hex(m[1]))
        expect(strokes).toEqual([accent])
    })
})
