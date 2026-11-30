// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { STYLES_CSS_URL } from '../../vite.palette'

/**
 * feat-297 (Р9): the scale of styles.css. Spacing and type are in `rem`, so the user's font size
 * (the root font size, 14–20 px) scales them; radii stay in px; motion has two durations, one
 * easing, and none at all under `prefers-reduced-motion`. The browser side of the scaling is
 * e2e/mock/font-scale.spec.ts.
 */

const css = readFileSync(STYLES_CSS_URL, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

const MEDIA = /@media([^{]*)\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}/g

const declarationsOf = (source: string, selector: string): Record<string, string> => {
    const tokens: Record<string, string> = {}
    for (const rule of source.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        if (!rule[1].split(',').some((part) => part.trim() === selector)) continue
        for (const match of rule[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
            tokens[match[1]] = match[2].trim()
        }
    }
    return tokens
}

/** The tokens of `:root` outside any media query. */
const root = declarationsOf(css.replace(MEDIA, ''), ':root')

const mediaBody = (query: string): string => {
    for (const match of css.matchAll(MEDIA)) {
        if (match[1].includes(query)) return match[2]
    }
    throw new Error(`styles.css: no @media ${query}`)
}

describe('design tokens (Р9)', () => {
    it.each([
        ['--space-1', '0.25rem'], // 4
        ['--space-2', '0.5rem'], // 8
        ['--space-3', '0.75rem'], // 12
        ['--space-4', '1rem'], // 16
        ['--space-5', '1.25rem'], // 20
        ['--space-6', '1.5rem'], // 24
        ['--space-8', '2rem'], // 32
        ['--space-12', '3rem'], // 48
    ])('spacing %s is %s', (name, value) => {
        expect(root[name]).toBe(value)
    })

    it.each([
        ['--font-size-xs', '0.75rem'], // 12
        ['--font-size-sm', '0.8125rem'], // 13
        ['--font-size-base', '0.875rem'], // 14
        ['--font-size-md', '1rem'], // 16
        ['--font-size-lg', '1.125rem'], // 18
        ['--font-size-xl', '1.375rem'], // 22
        ['--font-size-2xl', '1.75rem'], // 28
        ['--font-weight-regular', '400'],
        ['--font-weight-medium', '500'],
        ['--font-weight-semibold', '600'],
    ])('type %s is %s', (name, value) => {
        expect(root[name]).toBe(value)
    })

    it.each(['--line-height-tight', '--line-height-snug', '--line-height-base'])(
        'line height %s is unitless',
        (name) => {
            expect(root[name]).toMatch(/^\d(\.\d+)?$/)
        },
    )

    it.each([
        ['--radius-card', '16px'],
        ['--radius-control', '10px'],
        ['--radius-badge', '8px'],
    ])('radius %s is %s', (name, value) => {
        expect(root[name]).toBe(value)
    })

    it('moves in 120 / 180 ms on one easing, and not at all when asked for less motion', () => {
        expect(root['--duration-fast']).toBe('120ms')
        expect(root['--duration-base']).toBe('180ms')
        expect(root['--ease-standard']).toMatch(/^cubic-bezier\(/)

        const reduced = declarationsOf(mediaBody('prefers-reduced-motion: reduce'), ':root')
        expect(reduced['--duration-fast']).toBe('0ms')
        expect(reduced['--duration-base']).toBe('0ms')
    })

    it('squeezes a pressed button only when the system does not ask for less motion', () => {
        // feat-306: a `transform: none` under `reduce` loses to a later top-level
        // `button:active` of the same specificity, so the squeeze itself must sit under
        // `no-preference` and nowhere else.
        const transformsOf = (source: string): string[] =>
            [...source.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
                .filter((rule) => rule[1].split(',').some((part) => /:active\b/.test(part)))
                .filter(
                    (rule) => rule[1].includes('button') && /(^|[;\s])transform\s*:/.test(rule[2]),
                )
                .map((rule) => rule[1].trim())

        expect(transformsOf(css.replace(MEDIA, ''))).toEqual([])
        expect(transformsOf(mediaBody('prefers-reduced-motion: no-preference'))).toEqual([
            'button:active',
        ])
    })

    it('keeps no px font size scaled by hand in the global styles', () => {
        expect(css).not.toMatch(/calc\(\d+px \* var\(--app-font-scale/)
    })
})

const SRC = fileURLToPath(new URL('../', import.meta.url))

const sourceFiles = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) return name === '__tests__' ? [] : sourceFiles(path)
        return /\.(css|vue)$/.test(name) ? [path] : []
    })

describe('one phone breakpoint (feat-306)', () => {
    // A phone is below 768px: `max-width: 767.98px`, and `min-width: 768px` for the wider
    // layouts (stores/state.ts isMobile agrees). `max-width: 768px` overlapped the two at 768.
    it('no media query uses max-width: 768px', () => {
        const offenders = sourceFiles(SRC).filter((path) =>
            /max-width:\s*768px/.test(readFileSync(path, 'utf8')),
        )
        expect(offenders.map((path) => path.slice(SRC.length))).toEqual([])
    })
})
