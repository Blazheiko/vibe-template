import type { ColorTheme } from 'shared/enums'

import './palettes.css'

// The public entry of the `themes` module in the frontend (modules/themes/module.json): the extra
// palettes, their rules (palettes.css, loaded with the app's styles) and their names for the
// `palettes` slot of utils/palettes.ts. The default palette is the base's.

/** The `palettes` slot of utils/palettes.ts, in the order the account page offers them. */
export const themesModulePalettes: readonly ColorTheme[] = [
    'mint',
    'lavender',
    'rose',
    'sunset',
    'monochrome',
]
