import {
    ACCOUNT_POINTER_KEY,
    DEVICE_KEYS,
    accountCacheKey,
    colorThemeOrNull,
    fontSizeOrNull,
    readStorage,
    themeOrNull,
} from '@/utils/preference-keys'

/**
 * The first frame (feat-304, Р14). `vite.theme-boot.ts` builds this module into `/theme-boot.js`,
 * a classic script at the top of <head>: it runs before the stylesheet applies and before the
 * app's module, so a saved palette and mode are on <html> in the very first frame. It reads what
 * `stores/state.ts` saved (the same keys, `utils/preference-keys.ts`) and sets only
 * `data-theme`, the `dark-theme` class and the font size. No network. A value it does not know,
 * or a localStorage that throws, leaves what index.html has: the default palette, light.
 * The app is not part of it: the store applies the same preferences again when it starts.
 */

interface FirstFrame {
    theme: unknown
    colorTheme: unknown
    fontSize: unknown
}

const parse = (raw: string | null): Record<string, unknown> | null => {
    if (raw === null) return null
    try {
        const value: unknown = JSON.parse(raw)
        return typeof value === 'object' && value !== null
            ? (value as Record<string, unknown>)
            : {}
    } catch {
        return null
    }
}

/** Like the store: the cache of the account signed in last, else the device's own choice. */
function savedPreferences(): FirstFrame {
    const pointer = readStorage(ACCOUNT_POINTER_KEY)
    const account = pointer === null ? null : parse(readStorage(accountCacheKey(pointer)))
    if (account !== null) return account as unknown as FirstFrame
    const fontSize = readStorage(DEVICE_KEYS.fontSize)
    return {
        theme: readStorage(DEVICE_KEYS.theme),
        colorTheme: readStorage(DEVICE_KEYS.colorTheme),
        fontSize: fontSize === null ? null : Number(fontSize),
    }
}

const systemIsDark = (): boolean =>
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches

export function applyFirstFrame(root: HTMLElement = document.documentElement): void {
    const saved = savedPreferences()
    const theme = themeOrNull(saved.theme)
    const colorTheme = colorThemeOrNull(saved.colorTheme)
    const fontSize = fontSizeOrNull(saved.fontSize)

    if (colorTheme !== null) root.setAttribute('data-theme', colorTheme)
    // Р13: the system mode decides only while no mode is chosen.
    if (theme === null ? systemIsDark() : theme === 'dark') root.classList.add('dark-theme')
    if (fontSize !== null) root.style.fontSize = `${String(fontSize)}px`
}
