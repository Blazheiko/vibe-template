import { moduleInstalled } from './modules.js'
import type { Page, Route } from '@playwright/test'
import { expect, test } from './support.js'

// The saved palette and mode are on <html> before the app's module runs, so the
// first frame never flashes ocean or light. The module script is deferred and runs before
// DOMContentLoaded, so a check at that event would pass with the store alone: these tests hold
// the response of the app's entry chunk instead and read <html> while it is held.

const ENTRY_CHUNK = /\/assets\/index-[\w-]+\.js$/
const THEME_BOOT = /\/theme-boot\.js$/

/** What the store saved for an account in dark mode with the rose palette. */
const ROSE_DARK = {
    'prefs:current': '7',
    'prefs:7': JSON.stringify({
        locale: null,
        timeZone: null,
        theme: 'dark',
        colorTheme: 'rose',
        fontSize: null,
    }),
}

/** The same with a saved font size. */
const ROSE_DARK_LARGE = {
    ...ROSE_DARK,
    'prefs:7': JSON.stringify({
        locale: null,
        timeZone: null,
        theme: 'dark',
        colorTheme: 'rose',
        fontSize: 20,
    }),
}

interface Frame {
    theme: string | null
    dark: boolean
    /** The inline font size of <html>; '' leaves the stylesheet's. */
    fontSize: string
    appMounted: boolean
}

/** <html> as it is now; `appMounted`: the app put anything into #app. */
const frame = async (page: Page): Promise<Frame> =>
    JSON.parse(
        await page.evaluate<string>(`JSON.stringify({
            theme: document.documentElement.getAttribute('data-theme'),
            dark: document.documentElement.classList.contains('dark-theme'),
            fontSize: document.documentElement.style.fontSize,
            appMounted: (document.getElementById('app')?.childElementCount ?? 0) > 0,
        })`),
    ) as Frame

/** Holds every response to `url` until the test ends; resolves when the first one arrives. */
async function hold(page: Page, url: RegExp) {
    let release = () => {}
    const released = new Promise<void>((resolve) => {
        release = resolve
    })
    let arrived = () => {}
    const requested = new Promise<void>((resolve) => {
        arrived = resolve
    })
    await page.route(url, async (route: Route) => {
        arrived()
        await released
        await route.continue().catch(() => {})
    })
    return { requested, release }
}

const saved = (page: Page, storage: Record<string, string>) =>
    page.addInitScript(
        `for (const [key, value] of Object.entries(${JSON.stringify(storage)})) localStorage.setItem(key, value)`,
    )

/** The first frame: the page is parsed, the app's entry chunk has not run. */
async function firstFrame(page: Page): Promise<Frame> {
    const entry = await hold(page, ENTRY_CHUNK)
    try {
        await page.goto('/', { waitUntil: 'commit' })
        await entry.requested
        await page.waitForFunction(`document.readyState !== 'loading'`)
        const result = await frame(page)
        expect(result.appMounted).toBe(false)
        return result
    } finally {
        entry.release()
    }
}

// A saved palette other than ocean takes effect with the `themes` module only.
const SAVED_THEME = moduleInstalled('themes') ? 'rose' : 'ocean'

test.describe('the first frame', () => {
    test.beforeEach(({ api }) => {
        api.ignoreOtherRequests()
    })

    test('shows the saved palette and dark mode before the app runs', async ({ page }) => {
        await saved(page, ROSE_DARK)

        expect(await firstFrame(page)).toEqual({
            theme: SAVED_THEME,
            dark: true,
            fontSize: '',
            appMounted: false,
        })
    })

    test('shows the saved font size before the app runs', async ({ page }) => {
        await saved(page, ROSE_DARK_LARGE)

        expect(await firstFrame(page)).toEqual({
            theme: SAVED_THEME,
            dark: true,
            fontSize: '20px',
            appMounted: false,
        })
    })

    test('shows ocean without saved preferences', async ({ page }) => {
        expect(await firstFrame(page)).toEqual({
            theme: 'ocean',
            dark: false,
            fontSize: '',
            appMounted: false,
        })
    })

    test('keeps the HTML defaults for values it does not know', async ({ page }) => {
        await saved(page, { 'prefs:current': '7', 'prefs:7': '{"colorTheme":"neon"}' })

        expect(await firstFrame(page)).toEqual({
            theme: 'ocean',
            dark: false,
            fontSize: '',
            appMounted: false,
        })
    })

    // The check depends on the script: while /theme-boot.js is held, <html> is still what
    // index.html ships, so the first test would fail without it.
    test('is ocean and light while /theme-boot.js is held', async ({ page }) => {
        await saved(page, ROSE_DARK)
        const script = await hold(page, THEME_BOOT)
        try {
            await page.goto('/', { waitUntil: 'commit' })
            await script.requested

            expect(await frame(page)).toEqual({
                theme: 'ocean',
                dark: false,
                fontSize: '',
                appMounted: false,
            })
        } finally {
            script.release()
        }
    })
})
