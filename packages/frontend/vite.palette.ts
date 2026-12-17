import { existsSync, readFileSync } from 'node:fs'
// The source, not the `shared/enums` package: see the comment on the import in vite.product.ts.
import {
    COLOR_THEMES,
    DEFAULT_COLOR_THEME,
    type ColorTheme,
} from '../shared/src/enums/preferences.ts'

/**
 * The palettes of src/styles.css as plain values, for the files a browser or an OS reads before
 * any CSS: index.html, manifest.json (vite.product.ts), and the tests that check the files which
 * cannot import anything (palette-consistency.spec.ts, pwa-images.spec.ts). styles.css stays the
 * one place a palette colour is written.
 */

export const STYLES_CSS_URL = new URL('./src/styles.css', import.meta.url)
/** The extra palettes of the `themes` module, when it is installed. */
export const THEMES_CSS_URL = new URL('./src/modules/themes/palettes.css', import.meta.url)

/** styles.css, then the palettes of the `themes` module when they are there (the app's order). */
export const readPaletteSources = (): string =>
    readFileSync(STYLES_CSS_URL, 'utf8') +
    (existsSync(THEMES_CSS_URL) ? `\n${readFileSync(THEMES_CSS_URL, 'utf8')}` : '')

/**
 * Custom properties by name (`--accent-color`), values as written (an alias resolved), hex in
 * lower case.
 */
export type Tokens = Readonly<Record<string, string>>

/** The tokens of each drawn palette, by name. */
export type PaletteTokens = Readonly<Partial<Record<ColorTheme, Tokens>>>

export interface Palettes {
    /**
     * The palettes the stylesheets draw, in the order of COLOR_THEMES: the default one always, the
     * others when they have a rule (the `themes` module).
     */
    readonly drawn: readonly ColorTheme[]
    /** Every token of a palette in light mode: `:root`, then `[data-theme='…']`. */
    readonly light: PaletteTokens
    /** In dark mode: also `.dark-theme`, then `.dark-theme[data-theme='…']`. */
    readonly dark: PaletteTokens
}

/** The tokens of a drawn palette; a palette the stylesheets do not draw fails. */
export function paletteOf(tokens: PaletteTokens, theme: ColorTheme): Tokens {
    const found = tokens[theme]
    if (found === undefined) throw new Error(`no palette "${theme}" in the stylesheets`)
    return found
}

const parseDeclarations = (body: string): Record<string, string> => {
    const tokens: Record<string, string> = {}
    for (const [, name = '', raw = ''] of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
        const value = raw.trim()
        tokens[name] = /^#[0-9a-f]+$/i.test(value) ? value.toLowerCase() : value
    }
    return tokens
}

interface Rule {
    selectors: string[]
    body: string
}

/**
 * The top-level style rules of a stylesheet (comments already stripped). An at-rule block
 * (@media, @supports, @font-face…) is skipped whole: a token it overrides holds only under its
 * condition, so it is not the palette's value.
 */
const topLevelRules = (css: string): Rule[] => {
    const rules: Rule[] = []
    let depth = 0
    let start = 0
    let prelude = ''
    let bodyStart = 0
    for (let i = 0; i < css.length; i++) {
        const char = css[i]
        if (char === '{') {
            if (depth === 0) {
                prelude = css.slice(start, i).trim()
                bodyStart = i + 1
            }
            depth += 1
        } else if (char === '}' && depth > 0) {
            depth -= 1
            if (depth === 0) {
                if (!prelude.startsWith('@')) {
                    const selectors = prelude.split(',').map((part) => part.trim())
                    rules.push({ selectors, body: css.slice(bodyStart, i) })
                }
                start = i + 1
            }
        } else if (char === ';' && depth === 0) {
            // A statement at-rule (`@import …;`, `@charset …;`).
            start = i + 1
        }
    }
    return rules
}

/** The custom properties of the top-level rules whose selector list contains `selector`. */
const rulesOf = (rules: readonly Rule[], selector: string): Record<string, string> => {
    let tokens: Record<string, string> = {}
    for (const rule of rules) {
        if (rule.selectors.includes(selector)) {
            tokens = { ...tokens, ...parseDeclarations(rule.body) }
        }
    }
    return tokens
}

/**
 * An alias (`--bg-primary: var(--surface-0)`) gets the value it ends up with in
 * that palette and mode, so a reader of `--bg-primary` sees a colour. Other values stay as written.
 */
const resolveAliases = (tokens: Record<string, string>): Tokens => {
    const resolved: Record<string, string> = {}
    for (const [name, value] of Object.entries(tokens)) {
        let final = value
        if (value.startsWith('var(')) {
            try {
                final = resolveToken(tokens, name)
            } catch {
                // A reference to a property outside styles.css (set at run time): as written.
            }
        }
        resolved[name] = final
    }
    return resolved
}

export function readPalettes(css: string = readPaletteSources()): Palettes {
    const source = topLevelRules(css.replace(/\/\*[\s\S]*?\*\//g, ''))
    const root = rulesOf(source, ':root')
    const dark = rulesOf(source, '.dark-theme')
    const light: Partial<Record<ColorTheme, Tokens>> = {}
    const darkPalettes: Partial<Record<ColorTheme, Tokens>> = {}
    const drawn: ColorTheme[] = []
    for (const theme of COLOR_THEMES) {
        const own = rulesOf(source, `[data-theme='${theme}']`)
        if (!own['--accent-color']) {
            // Only the default palette must be there; another one comes with a module.
            if (theme === DEFAULT_COLOR_THEME)
                throw new Error(`styles.css: no palette for "${theme}"`)
            continue
        }
        // Without its own dark rule a palette would keep the light accent in dark mode.
        const ownDark = rulesOf(source, `.dark-theme[data-theme='${theme}']`)
        if (!ownDark['--accent-color'])
            throw new Error(`styles.css: no dark palette for "${theme}"`)
        light[theme] = resolveAliases({ ...root, ...own })
        darkPalettes[theme] = resolveAliases({ ...root, ...own, ...dark, ...ownDark })
        drawn.push(theme)
    }
    return { drawn, light, dark: darkPalettes }
}

/** `#4a79a0` → `[74, 121, 160]`; a hex token is expected, anything else fails. */
export function hexToRgb(hex: string): [number, number, number] {
    const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
    if (!match) throw new Error(`not a #rrggbb colour: ${hex}`)
    const [, r = '', g = '', b = ''] = match
    return [parseInt(r, 16), parseInt(g, 16), parseInt(b, 16)]
}

const channel = (value: number): number => {
    const c = value / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

const luminance = (hex: string): number => {
    const [r, g, b] = hexToRgb(hex)
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

/** The WCAG 2 contrast ratio of two `#rrggbb` colours (1…21). */
export function contrastRatio(a: string, b: string): number {
    const [high = 0, low = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x)
    return (high + 0.05) / (low + 0.05)
}

/**
 * The value a token ends up with: follows `var(--x)` and `var(--x, fallback)` through `tokens`
 * (as returned by readPalettes), so `--accent-text: var(--accent-hover)` gives a hex.
 */
export function resolveToken(tokens: Tokens, name: string, seen: readonly string[] = []): string {
    if (seen.includes(name)) throw new Error(`styles.css: cyclic ${[...seen, name].join(' -> ')}`)
    const value = tokens[name]
    if (value === undefined) throw new Error(`styles.css: no token ${name}`)
    const ref = /^var\(\s*(--[\w-]+)\s*(?:,\s*(.+))?\)$/.exec(value)
    if (!ref) return /^#[0-9a-f]+$/i.test(value) ? value.toLowerCase() : value
    const [, target = '', fallback] = ref
    if (!(target in tokens) && fallback) {
        return resolveToken({ ...tokens, [name]: fallback.trim() }, name, seen)
    }
    return resolveToken(tokens, target, [...seen, name])
}
