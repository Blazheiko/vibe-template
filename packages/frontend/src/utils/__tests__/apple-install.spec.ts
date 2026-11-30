import { describe, expect, it } from 'vitest'
import { appInstallUrl, detectAppleInstallPlatform } from '../apple-install'

// feat-292 (T1): which Apple install instructions a browser gets.

const UA = {
    iphoneSafari:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    // devices['iPhone 12'] of Playwright 1.64.1
    playwrightIphone:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1',
    // iPadOS asks for the desktop site: a Macintosh user agent.
    ipadSafari:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
    chromeIos:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
    firefoxIos:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15',
    instagramIos:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0.25.101 (iPhone14,5; iOS 18_0; en_US; en)',
    // Telegram's in-app browser: a bare WKWebView user agent, no Safari/.
    telegramIos:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
    macSafari17:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
    macSafari16:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Safari/605.1.15',
    macChrome:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    macFirefox:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0',
    macEdge:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
    androidChrome:
        'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    androidFirefox: 'Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0',
    samsungInternet:
        'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36',
    windowsFirefox:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
}

describe('detectAppleInstallPlatform', () => {
    it.each([
        ['iPhone Safari', UA.iphoneSafari, 5, 'ios-safari'],
        ['iPhone 12 of Playwright', UA.playwrightIphone, 1, 'ios-safari'],
        ['iPadOS Safari (Macintosh user agent, touch points)', UA.ipadSafari, 5, 'ios-safari'],
        ['Chrome on iOS', UA.chromeIos, 5, 'ios-other'],
        [
            'Chrome on iPadOS (Macintosh user agent, touch points)',
            UA.ipadSafari.replace('Version/18.0 ', 'CriOS/131.0.6778.73 '),
            5,
            'ios-other',
        ],
        ['Firefox on iOS', UA.firefoxIos, 5, 'ios-other'],
        ['Instagram in-app browser', UA.instagramIos, 5, 'ios-other'],
        ['Telegram in-app browser (WKWebView, no Safari/)', UA.telegramIos, 5, 'ios-other'],
        ['Safari 17 on macOS', UA.macSafari17, 0, 'macos-safari'],
        ['Safari 17 on a Mac with a touch screen (1 point)', UA.macSafari17, 1, 'macos-safari'],
        ['Safari 16 on macOS: no Add to Dock', UA.macSafari16, 0, null],
        ['Chrome on macOS', UA.macChrome, 0, null],
        ['Firefox on macOS', UA.macFirefox, 0, null],
        ['Edge on macOS', UA.macEdge, 0, null],
        ['Chrome on Android', UA.androidChrome, 5, null],
        ['Firefox on Android', UA.androidFirefox, 5, null],
        ['Samsung Internet', UA.samsungInternet, 5, null],
        ['Firefox on Windows', UA.windowsFirefox, 0, null],
    ])('%s', (_name, userAgent, maxTouchPoints, expected) => {
        expect(detectAppleInstallPlatform({ userAgent, maxTouchPoints })).toBe(expected)
    })

    it('reads a two-or-more digit Safari version', () => {
        const ua = UA.macSafari17.replace('Version/17.4', 'Version/100.0')
        expect(detectAppleInstallPlatform({ userAgent: ua, maxTouchPoints: 0 })).toBe(
            'macos-safari',
        )
    })
})

describe('appInstallUrl', () => {
    it('is the start address of the app, whatever page the user is on', () => {
        expect(appInstallUrl('https://app.example.com')).toBe('https://app.example.com/')
    })
})
