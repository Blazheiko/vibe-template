import { describe, expect, it } from 'vitest'
import { COLOR_THEMES } from 'shared/enums'

import { readPalettes } from '../../vite.palette'

// Review fix (feat-294): only top-level rules are a palette. A `:root` or `[data-theme]` rule
// inside an at-rule (@media, @supports) applies only under its condition, so it is not the value
// index.html, the manifest or the contrast test should read.

const palettes = COLOR_THEMES.map(
    (theme) => `[data-theme='${theme}'] { --accent-color: #112233; --surface-0: #fafafa; }`,
).join('\n')

describe('readPalettes', () => {
    it('reads :root, .dark-theme and the palettes of the top level', () => {
        const css = `:root { --text-primary: #111111; }\n.dark-theme { --text-primary: #EEEEEE; }\n${palettes}`
        const { light, dark } = readPalettes(css)
        expect(light.ocean['--text-primary']).toBe('#111111')
        expect(dark.ocean['--text-primary']).toBe('#eeeeee')
        expect(light.ocean['--accent-color']).toBe('#112233')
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
        expect(light.ocean['--header-height']).toBe('56px')
        expect(light.ocean['--text-primary']).toBe('#111111')
        expect(light.ocean['--accent-color']).toBe('#112233')
        expect(light.ocean['--surface-0']).toBe('#fafafa')
        expect(dark.ocean['--text-primary']).toBe('#eeeeee')
    })
})
