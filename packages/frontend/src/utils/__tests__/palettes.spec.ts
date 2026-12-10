import { describe, expect, it } from 'vitest'
import { COLOR_THEMES, DEFAULT_COLOR_THEME } from 'shared/enums'

import { drawnPalette, PALETTES } from '@/utils/palettes'

describe('the palettes the app draws', () => {
    it('start with the default palette and are palettes of the catalog, each once', () => {
        expect(PALETTES[0]).toBe(DEFAULT_COLOR_THEME)
        expect(PALETTES.every((palette) => COLOR_THEMES.includes(palette))).toBe(true)
        expect(new Set(PALETTES).size).toBe(PALETTES.length)
    })

    it('a drawn palette is kept, any other (or none) is shown as the default', () => {
        for (const palette of PALETTES) expect(drawnPalette(palette)).toBe(palette)
        for (const palette of COLOR_THEMES.filter((name) => !PALETTES.includes(name))) {
            expect(drawnPalette(palette)).toBeNull()
        }
        expect(drawnPalette(null)).toBeNull()
    })
})
