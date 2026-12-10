import { DEFAULT_COLOR_THEME, type ColorTheme } from 'shared/enums'
// @module-imports
import { themesModulePalettes } from '@/modules/themes'

/**
 * The palettes this app draws: the default one, and those a module adds at the slot (`themes`).
 * The catalog (`COLOR_THEMES` of shared/enums) names every palette a profile may keep; one this
 * app does not draw is shown as the default (the store, /theme-boot.js) and is not offered on the
 * account page.
 */
export const PALETTES: readonly ColorTheme[] = [
    DEFAULT_COLOR_THEME,
    // @module-slot palettes
    ...themesModulePalettes,
]

/** `value` when this app draws it, else null (shown as the default). */
export const drawnPalette = (value: ColorTheme | null): ColorTheme | null =>
    value !== null && PALETTES.includes(value) ? value : null
