// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { COLOR_THEMES } from 'shared/enums'

import { paletteOf, readPalettes } from '../../vite.palette'

// Review fix: only top-level rules are a palette. A `:root` or `[data-theme]` rule
// inside an at-rule (@media, @supports) applies only under its condition, so it is not the value
// index.html, the manifest or the contrast test should read.

const lightPalette = (theme: string): string =>
    `[data-theme='${theme}'] { --accent-color: #112233; --surface-0: #fafafa; }`
const darkPalette = (theme: string): string =>
    `.dark-theme[data-theme='${theme}'] { --accent-color: #aabbcc; }`
const palettes = COLOR_THEMES.flatMap((theme) => [lightPalette(theme), darkPalette(theme)]).join(
    '\n',
)

describe('readPalettes', () => {
    it('reads :root, .dark-theme and the palettes of the top level', () => {
        const css = `:root { --text-primary: #111111; }\n.dark-theme { --text-primary: #EEEEEE; }\n${palettes}`
        const { light, dark } = readPalettes(css)
        expect(paletteOf(light, 'ocean')['--text-primary']).toBe('#111111')
        expect(paletteOf(dark, 'ocean')['--text-primary']).toBe('#eeeeee')
        expect(paletteOf(light, 'ocean')['--accent-color']).toBe('#112233')
    })

    it('ignores rules nested in @media and other at-rules', () => {
        const css = [
            ':root { --text-primary: #111111; --header-height: 56px; }',
            '@media (max-width: 768px) { :root { --header-height: 52px; --text-primary: #222222; } }',
            '@media (prefers-color-scheme: dark) {',
            "    [data-theme='ocean'] { --accent-color: #ffffff; }",
            '    .dark-theme { --text-primary: #333333; }',
            '}',
            '@supports (color: red) { :root { --surface-0: #000000; } }',
            '.dark-theme { --text-primary: #eeeeee; }',
            palettes,
        ].join('\n')
        const { light, dark } = readPalettes(css)
        const ocean = paletteOf(light, 'ocean')
        expect(ocean['--header-height']).toBe('56px')
        expect(ocean['--text-primary']).toBe('#111111')
        expect(ocean['--accent-color']).toBe('#112233')
        expect(ocean['--surface-0']).toBe('#fafafa')
        expect(paletteOf(dark, 'ocean')['--text-primary']).toBe('#eeeeee')
    })

    it('reads the dark palette rule of each palette', () => {
        expect(paletteOf(readPalettes(palettes).dark, 'ocean')['--accent-color']).toBe('#aabbcc')
    })

    // A palette without its dark rule would silently get the light accent in dark mode.
    it.each([
        ['dark', 'mint'],
        ['light', 'ocean'],
        ['dark', 'ocean'],
    ] as const)('fails when the %s rule of %s is missing', (mode, missing) => {
        const css = COLOR_THEMES.flatMap((theme) => [
            mode === 'light' && theme === missing ? '' : lightPalette(theme),
            mode === 'dark' && theme === missing ? '' : darkPalette(theme),
        ]).join('\n')
        expect(() => readPalettes(css)).toThrow(
            mode === 'dark' ? `no dark palette for "${missing}"` : `no palette for "${missing}"`,
        )
    })

    // The default palette is the base's; the others come with the `themes` module.
    it('draws the palettes the stylesheets have, the default one first', () => {
        const css = ['ocean', 'rose'].flatMap((theme) => [lightPalette(theme), darkPalette(theme)])
        const { drawn, light } = readPalettes(css.join('\n'))
        expect(drawn).toEqual(['ocean', 'rose'])
        expect(light.mint).toBeUndefined()
        expect(() => paletteOf(light, 'mint')).toThrow('no palette "mint"')
    })
})
