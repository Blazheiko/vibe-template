import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Profile } from 'shared'
// Every palette of the catalog drawn, whatever modules the tree has: these cases are about the
// saved choice, not about the `themes` module (state-palettes.spec.ts covers an undrawn one).
vi.mock('@/utils/palettes', async () => {
    const { COLOR_THEMES } = await import('shared/enums')
    return { PALETTES: COLOR_THEMES, drawnPalette: <T>(value: T): T => value }
})

import { useStateStore } from '@/stores/state'
import { applyFirstFrame } from '@/theme-boot'

// /theme-boot.js gives <html> the saved mode, palette and font size before the
// app's module runs. The store writes the preferences here, the script reads them: if the two
// disagreed on a key, the script would show the defaults and these tests would fail.

let systemIsDark = false

const prefs = (fields: Partial<Profile['preferences']> = {}): Profile['preferences'] => ({
    locale: null,
    timeZone: null,
    theme: null,
    colorTheme: null,
    fontSize: null,
    ...fields,
})

const html = document.documentElement

/** <html> as index.html ships it: the default palette, light, no font size. */
function resetHtml() {
    html.className = ''
    html.setAttribute('data-theme', 'ocean')
    html.removeAttribute('style')
}

/** What the first frame shows: the attributes the script sets on <html>. */
const frame = () => ({
    theme: html.getAttribute('data-theme'),
    dark: html.classList.contains('dark-theme'),
    fontSize: html.style.fontSize,
})

/** The first frame of the script after the store, in an earlier page, saved its preferences. */
function bootAfter(save: (state: ReturnType<typeof useStateStore>) => void) {
    setActivePinia(createPinia())
    save(useStateStore())
    resetHtml()
    applyFirstFrame()
    return frame()
}

beforeEach(() => {
    localStorage.clear()
    systemIsDark = false
    vi.stubGlobal(
        'matchMedia',
        vi.fn((query: string) => ({
            matches: query === '(prefers-color-scheme: dark)' ? systemIsDark : false,
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
        })),
    )
    resetHtml()
})
afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    resetHtml()
})

describe('theme-boot: the first frame', () => {
    it('shows the palette, mode and font size the store saved for the account', () => {
        expect(
            bootAfter((state) => {
                state.showAccountPreferences(
                    '7',
                    prefs({ theme: 'dark', colorTheme: 'rose', fontSize: 18 }),
                )
            }),
        ).toEqual({ theme: 'rose', dark: true, fontSize: '18px' })
    })

    it('shows the device preferences the store saved while nobody was signed in', () => {
        expect(
            bootAfter((state) => {
                state.setDevicePreference('theme', 'dark')
                state.setDevicePreference('colorTheme', 'mint')
                state.setDevicePreference('fontSize', 14)
            }),
        ).toEqual({ theme: 'mint', dark: true, fontSize: '14px' })
    })

    it('shows the device preferences again after the account signed out', () => {
        expect(
            bootAfter((state) => {
                state.setDevicePreference('colorTheme', 'sunset')
                state.showAccountPreferences('7', prefs({ colorTheme: 'rose', theme: 'dark' }))
                state.showDevicePreferences()
            }),
        ).toEqual({ theme: 'sunset', dark: false, fontSize: '' })
    })

    it('follows the system mode while no mode is chosen, like the store', () => {
        systemIsDark = true
        expect(
            bootAfter((state) => {
                state.showAccountPreferences('7', prefs({ colorTheme: 'rose' }))
            }),
        ).toEqual({ theme: 'rose', dark: true, fontSize: '' })
    })

    it('matches the first frame the store itself gives the same storage', () => {
        const booted = bootAfter((state) => {
            state.showAccountPreferences(
                '9',
                prefs({ theme: 'light', colorTheme: 'lavender', fontSize: 20 }),
            )
        })
        resetHtml()
        setActivePinia(createPinia())
        useStateStore()
        expect(frame()).toEqual(booted)
    })

    it('keeps the HTML defaults without saved preferences', () => {
        applyFirstFrame()
        expect(frame()).toEqual({ theme: 'ocean', dark: false, fontSize: '' })
    })

    it('keeps the HTML defaults for values it does not know', () => {
        localStorage.setItem('prefs:current', '7')
        localStorage.setItem(
            'prefs:7',
            JSON.stringify({ theme: 'purple', colorTheme: 'neon', fontSize: 99 }),
        )
        applyFirstFrame()
        expect(frame()).toEqual({ theme: 'ocean', dark: false, fontSize: '' })

        localStorage.setItem('prefs:7', '{not json')
        localStorage.setItem('colorTheme', 'neon')
        localStorage.setItem('fontSize', '13')
        applyFirstFrame()
        expect(frame()).toEqual({ theme: 'ocean', dark: false, fontSize: '' })
    })

    it('keeps the HTML defaults when localStorage throws', () => {
        localStorage.setItem('colorTheme', 'rose')
        localStorage.setItem('theme', 'dark')
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
            throw new DOMException('blocked', 'SecurityError')
        })
        applyFirstFrame()
        expect(frame()).toEqual({ theme: 'ocean', dark: false, fontSize: '' })
    })
})
