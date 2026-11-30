// feat-292: which Apple install instructions this browser gets, if any. Safari has no
// `beforeinstallprompt`: the app is installed from the browser's own menu, and the dialog of the
// "Install App" item tells how. Chromium browsers use their native prompt (utils/pwa-install.ts)
// and get `null` here.
//
// iOS / iPadOS detection follows @khmyznikov/pwa-install (MIT,
// https://github.com/khmyznikov/pwa-install/blob/main/src/utils.ts): iPadOS reports a Macintosh
// user agent, and only the touch points tell it from a Mac.
//
// Not carried over from the library: its `OffscreenCanvas('webgl')` and `audio/wav` checks that
// tell other WebKit browsers on macOS from Safari. They depend on the GPU (headless WebKit on Linux
// may fail them) and are fingerprinting; the user agent checks below do the job.

export type AppleInstallPlatform = 'ios-safari' | 'ios-other' | 'macos-safari'

export interface AppleInstallEnv {
    userAgent: string
    maxTouchPoints: number
}

// Browsers on iOS that put their own token into Safari's user agent.
const IOS_OTHER_BROWSER =
    /CriOS|EdgiOS|FxiOS|OPiOS|OPT\/|Brave|Ddg|YaBrowser|GSA\/|FBAN|FBAV|Instagram|Line\/|MicroMessenger/

const MACOS_OTHER_BROWSER = /Chrome|Chromium|Edg|Firefox|OPR/

/** "Add to Dock" arrived with Safari 17. */
const MIN_MACOS_SAFARI = 17

/**
 * The install instructions for this browser: iOS first, so that iPadOS (a Macintosh user agent
 * with touch points) never lands in the macOS branch.
 *
 * - `ios-safari`: only on a positive match (`Version/` and `Safari/`, no other browser's token).
 *   In-app browsers (WKWebView in Telegram, Instagram, …) have no `Safari/` and become `ios-other`.
 * - `ios-other`: anything else on iOS / iPadOS.
 * - `macos-safari`: Safari 17+ on a Mac. The user agent does not tell the macOS version (Safari
 *   freezes it at 10_15_7), and "Add to Dock" needs macOS Sonoma 14+: Safari 17 on Ventura gets
 *   the item, and the dialog says Sonoma is required.
 */
export function detectAppleInstallPlatform(env: AppleInstallEnv): AppleInstallPlatform | null {
    const ua = env.userAgent
    const isIos = /iPhone|iPad|iPod/.test(ua) || (ua.includes('Mac') && env.maxTouchPoints > 2)
    if (isIos) {
        const isSafari =
            ua.includes('Version/') && ua.includes('Safari/') && !IOS_OTHER_BROWSER.test(ua)
        return isSafari ? 'ios-safari' : 'ios-other'
    }

    // More than 2 touch points went to iOS above; a Mac with a touch screen or Sidecar may report
    // 1 or 2 and is still a Mac.
    if (!ua.includes('Macintosh')) return null
    if (!ua.includes('Safari/') || MACOS_OTHER_BROWSER.test(ua)) return null
    const version = /Version\/(\d+)\./.exec(ua)
    if (version === null || Number(version[1]) < MIN_MACOS_SAFARI) return null
    return 'macos-safari'
}

/** The platform of the running browser; `null` outside a browser. */
export function currentAppleInstallPlatform(): AppleInstallPlatform | null {
    if (typeof navigator === 'undefined') return null
    return detectAppleInstallPlatform({
        userAgent: navigator.userAgent,
        maxTouchPoints: navigator.maxTouchPoints,
    })
}

/**
 * The address to install: the start address of the manifest (`start_url: '/'`), not the page
 * the user is on, whatever its path, query or hash.
 */
export function appInstallUrl(origin: string): string {
    return new URL('/', origin).href
}
