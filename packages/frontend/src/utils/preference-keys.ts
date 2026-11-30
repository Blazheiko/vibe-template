import {
    FONT_SIZE_MAX,
    FONT_SIZE_MIN,
    isColorTheme,
    isTheme,
    type ColorTheme,
    type Theme,
} from 'shared/enums'

/**
 * Where the interface preferences live in localStorage, and which values count. Two readers:
 * `stores/state.ts` (the app) and `theme-boot.ts` (`/theme-boot.js`, the first frame before any
 * module runs, feat-304, Р14). Both import this module, so they cannot disagree on a key.
 */

export type DevicePreference = 'theme' | 'colorTheme' | 'fontSize'

/** Browser-wide keys: the look of the anonymous pages (login, registration). */
export const DEVICE_KEYS: Readonly<Record<DevicePreference, string>> = {
    theme: 'theme',
    colorTheme: 'colorTheme',
    fontSize: 'fontSize',
}

/** The account whose cached preferences the next start shows in its first frame (Р10). */
export const ACCOUNT_POINTER_KEY = 'prefs:current'
export const accountCacheKey = (userId: string): string => `prefs:${userId}`

/** localStorage may be absent or throw (blocked storage): then nothing is stored. */
export const readStorage = (key: string): string | null => {
    try {
        return localStorage.getItem(key)
    } catch {
        return null
    }
}

export const themeOrNull = (value: unknown): Theme | null => (isTheme(value) ? value : null)

export const colorThemeOrNull = (value: unknown): ColorTheme | null =>
    isColorTheme(value) ? value : null

export const fontSizeOrNull = (value: unknown): number | null =>
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= FONT_SIZE_MIN &&
    value <= FONT_SIZE_MAX
        ? value
        : null
