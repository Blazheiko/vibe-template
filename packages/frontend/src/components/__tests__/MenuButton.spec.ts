import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { createI18n } from 'vue-i18n'
import en from '@/locales/en'
import pl from '@/locales/pl'
import uk from '@/locales/uk'
import { useStateStore } from '@/stores/state'
import MenuButton from '../MenuButton.vue'

vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/composables/useSessionLifecycle', () => ({
    useSessionLifecycle: () => ({ logout: vi.fn() }),
}))
vi.mock('@/composables/usePreferences', () => ({
    usePreferences: () => ({ toggleDarkMode: vi.fn() }),
}))
vi.mock('@/composables/usePwaInstallButton', async () => {
    const { ref } = await import('vue')
    return {
        usePwaInstallButton: () => ({
            isInstallAvailable: ref(false),
            applePlatform: ref(null),
            appleDialogOpen: ref(false),
            installApp: vi.fn(),
        }),
    }
})

const messagesOf = (locale: 'en' | 'uk' | 'pl') => ({ en, uk, pl })[locale]

const openMenu = async (locale: 'en' | 'uk' | 'pl', dark: boolean) => {
    const pinia = createPinia()
    const wrapper = mount(MenuButton, {
        global: {
            plugins: [pinia, createI18n({ legacy: false, locale, messages: { en, uk, pl } })],
        },
    })
    const state = useStateStore(pinia)
    state.setSystemDark(dark)
    await wrapper.find('button').trigger('click')
    // The toggle is in the account group, which opens on click.
    const groups = wrapper.findAll('.group-header')
    const account = groups.find((group) => group.text() === messagesOf(locale).menu.accountGroup)
    await account?.trigger('click')
    return wrapper
}

// feat-294 (owner decision 10): the toggle names the mode, not a "theme".
describe('MenuButton mode toggle', () => {
    it.each([
        ['en', false, 'Dark mode'],
        ['en', true, 'Light mode'],
        ['uk', false, 'Темний режим'],
        ['pl', true, 'Tryb jasny'],
    ] as const)('in %s (dark: %s) says "%s"', async (locale, dark, label) => {
        const wrapper = await openMenu(locale, dark)
        const items = wrapper.findAll('.menu-item').map((item) => item.text())
        expect(items).toContain(label)
    })
})
