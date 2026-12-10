import {
    colorThemeOrNull,
    fontSizeOrNull,
    readSavedPreferences,
    themeOrNull,
} from '@/utils/preference-keys'
import { drawnPalette } from '@/utils/palettes'

/**
 * The first frame. `vite.theme-boot.ts` builds this module into `/theme-boot.js`,
 * a classic script at the top of <head>: it runs before the stylesheet applies and before the
 * app's module, so a saved palette and mode are on <html> in the very first frame. It reads what
 * `stores/state.ts` saved, chosen as the store chooses it (`readSavedPreferences` in
 * `utils/preference-keys.ts`), and sets only `data-theme`, the `dark-theme` class and the font
 * size. No network. A value it does not know, a palette this app does not draw (utils/palettes.ts),
 * or a localStorage that throws, leaves what index.html has: the default palette, light. The app is not part of it: the store applies the
 * same preferences again when it starts.
 */

const systemIsDark = (): boolean =>
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches

export function applyFirstFrame(root: HTMLElement = document.documentElement): void {
    const saved = readSavedPreferences().values
    const theme = themeOrNull(saved.theme)
    const colorTheme = drawnPalette(colorThemeOrNull(saved.colorTheme))
    const fontSize = fontSizeOrNull(saved.fontSize)

    if (colorTheme !== null) root.setAttribute('data-theme', colorTheme)
    // The system mode decides only while no mode is chosen.
    if (theme === null ? systemIsDark() : theme === 'dark') root.classList.add('dark-theme')
    if (fontSize !== null) root.style.fontSize = `${String(fontSize)}px`
}
