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

/** A stored JSON object; `{}` for valid JSON that is not one, null for no value or no JSON. */
export const readStoredRecord = (key: string): Record<string, unknown> | null => {
    const raw = readStorage(key)
    if (raw === null) return null
    try {
        const value: unknown = JSON.parse(raw)
        return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
    } catch {
        return null
    }
}

/** The device's own choice (DEVICE_KEYS), as stored; the font size as a number. */
export function readDeviceValues(): Record<string, unknown> {
    const fontSize = readStorage(DEVICE_KEYS.fontSize)
    return {
        theme: readStorage(DEVICE_KEYS.theme),
        colorTheme: readStorage(DEVICE_KEYS.colorTheme),
        fontSize: fontSize === null ? null : Number(fontSize),
    }
}

export interface SavedPreferences {
    /** The account whose cache this is; null for the device's own choice. */
    owner: string | null
    /** As stored, not checked: each reader keeps the values it knows (the guards above). */
    values: Record<string, unknown>
}

/**
 * What a start shows first (Р10): the cache of the account signed in last, else the device's own
 * choice. The one place this is decided, for the store and for `/theme-boot.js`.
 */
export function readSavedPreferences(): SavedPreferences {
    const pointer = readStorage(ACCOUNT_POINTER_KEY)
    const account = pointer === null ? null : readStoredRecord(accountCacheKey(pointer))
    return account === null
        ? { owner: null, values: readDeviceValues() }
        : { owner: pointer, values: account }
}
