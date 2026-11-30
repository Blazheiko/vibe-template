import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import en from '@/locales/en'
import uk from '@/locales/uk'
import type { AppleInstallPlatform } from '@/utils/apple-install'
import AppleInstallDialog from '../AppleInstallDialog.vue'

// feat-292 (T2): the install dialog for Safari.

const mounted: { unmount(): void }[] = []

function open(platform: AppleInstallPlatform, locale: 'en' | 'uk' = 'en') {
    const wrapper = mount(AppleInstallDialog, {
        props: { platform },
        attachTo: document.body,
        global: { plugins: [createI18n({ legacy: false, locale, messages: { en, uk } })] },
    })
    mounted.push(wrapper)
    return wrapper
}

const dialog = (): HTMLElement => {
    const element = document.body.querySelector<HTMLElement>('[role="dialog"]')
    if (element === null) throw new Error('no dialog')
    return element
}
const steps = (): string[] =>
    Array.from(dialog().querySelectorAll('ol li')).map((li) => li.textContent.trim())
const byTestId = (id: string): HTMLElement => {
    const element = dialog().querySelector<HTMLElement>(`[data-testid="${id}"]`)
    if (element === null) throw new Error(`no ${id}`)
    return element
}

function stubClipboard(writeText: (text: string) => Promise<void>): void {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
}

afterEach(() => {
    while (mounted.length > 0) mounted.pop()?.unmount()
    Reflect.deleteProperty(navigator, 'clipboard')
    window.history.replaceState({}, '', '/')
})

describe('AppleInstallDialog', () => {
    it('is a dialog teleported to <body>, named after the app', () => {
        open('ios-safari')
        // The overlay sits right under <body>, not inside the component's own element.
        expect(dialog().parentElement?.parentElement).toBe(document.body)
        const titleId = dialog().getAttribute('aria-labelledby') ?? ''
        expect(document.getElementById(titleId)?.textContent).toMatch(/^Install /)
    })

    it('iPhone and iPad Safari: Share, Add to Home Screen, Open as Web App, Add', () => {
        open('ios-safari')
        const texts = steps()
        expect(texts).toHaveLength(4)
        expect(texts[0]).toContain('“Share”')
        expect(texts[1]).toContain('“Add to Home Screen”')
        expect(texts[2]).toContain('“Open as Web App”')
        expect(texts[3]).toContain('“Add”')
        expect(dialog().querySelector('[data-testid="apple-install-copy"]')).toBeNull()
    })

    it('macOS Safari: File, Add to Dock, Add, and the Sonoma note', () => {
        open('macos-safari')
        const texts = steps()
        expect(texts).toHaveLength(3)
        expect(texts[0]).toContain('“File”')
        expect(texts[1]).toContain('“Add to Dock”')
        expect(dialog().textContent).toContain('macOS Sonoma 14')
    })

    it('is translated', () => {
        open('ios-safari', 'uk')
        expect(steps()[1]).toContain('«На Початковий екран»')
    })

    it('another browser on iOS: its own Share menu first, Safari as the fallback', () => {
        open('ios-other')
        const texts = steps()
        expect(texts[0]).toContain('this browser’s “Share” menu')
        expect(dialog().textContent).toContain('open the link in Safari')
    })

    it('copies the start address of the app, not the page with its query and hash', async () => {
        window.history.replaceState({}, '', '/support?x=1#y')
        const writeText = vi.fn(() => Promise.resolve())
        stubClipboard(writeText)
        open('ios-other')
        byTestId('apple-install-copy').click()
        await flushPromises()
        expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/`)
        expect(dialog().querySelector('[role="status"]')?.textContent.trim()).toBe('Copied')
        expect(dialog().querySelector('[data-testid="apple-install-url"]')).toBeNull()
    })

    it('shows the start address to copy by hand when the clipboard refuses', async () => {
        window.history.replaceState({}, '', '/support?x=1#y')
        stubClipboard(() => Promise.reject(new Error('NotAllowedError')))
        open('ios-other')
        byTestId('apple-install-copy').click()
        await flushPromises()
        expect(dialog().querySelector('[role="status"]')?.textContent).toContain('Could not copy')
        expect(byTestId('apple-install-url').textContent).toBe(`${window.location.origin}/`)
    })

    it('shows the address to copy by hand where there is no clipboard API at all', async () => {
        // HTTP or a restricted WKWebView: navigator.clipboard is undefined.
        Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
        open('ios-other')
        byTestId('apple-install-copy').click()
        await flushPromises()
        expect(byTestId('apple-install-url').textContent).toBe(`${window.location.origin}/`)
    })

    it('closes from its button and on Escape', async () => {
        const wrapper = open('macos-safari')
        byTestId('apple-install-close').click()
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
        await flushPromises()
        expect(wrapper.emitted('close')).toHaveLength(2)
    })
})
