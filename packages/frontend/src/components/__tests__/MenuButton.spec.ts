import { beforeEach, describe, expect, it, vi } from 'vitest'
import { moduleInstalled } from '@/__tests__/modules'
import { mount } from '@vue/test-utils'
import { reactive } from 'vue'
import { createPinia } from 'pinia'
import { createI18n } from 'vue-i18n'
import en from '@/locales/en'
import pl from '@/locales/pl'
import uk from '@/locales/uk'
import { useStateStore } from '@/stores/state'
import MenuButton from '../MenuButton.vue'
import { at } from '../../__tests__/at'

/** The menu item of the support module, while it is installed. */
const SUPPORT = moduleInstalled('support') ? ['Support'] : []

const router = { push: vi.fn() }
const route = reactive<{ path: string; name?: string }>({ path: '/support', name: 'Support' })
vi.mock('vue-router', () => ({ useRouter: () => router, useRoute: () => route }))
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
        props: { dashboard: true },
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

// The Dashboard item and the navigation group.
describe('MenuButton navigation', () => {
    beforeEach(() => {
        router.push.mockClear()
        route.path = '/support'
        route.name = 'Support'
    })

    const open = async (dashboard: boolean, locale: 'en' | 'uk' | 'pl' = 'en') => {
        const wrapper = mount(MenuButton, {
            props: { dashboard },
            global: {
                plugins: [
                    createPinia(),
                    createI18n({ legacy: false, locale, messages: { en, uk, pl } }),
                ],
            },
        })
        await wrapper.find('button.menu-button').trigger('click')
        return wrapper
    }
    const navigationItems = (wrapper: Awaited<ReturnType<typeof open>>) =>
        at(wrapper.findAll('.group-items'), 0).findAll('.menu-item')

    it('Dashboard comes first in the navigation: Dashboard, Support, About', async () => {
        const wrapper = await open(true)
        expect(navigationItems(wrapper).map((item) => item.text())).toEqual([
            'Dashboard',
            ...SUPPORT,
            'About',
        ])
    })

    it.each([
        ['uk', 'Огляд'],
        ['pl', 'Przegląd'],
    ] as const)('is labelled in %s as "%s"', async (locale, label) => {
        const wrapper = await open(true, locale)
        expect(navigationItems(wrapper)[0]?.text()).toBe(label)
    })

    it('has no Dashboard item when the header says so (a recovery session)', async () => {
        const wrapper = await open(false)
        expect(navigationItems(wrapper).map((item) => item.text())).toEqual([...SUPPORT, 'About'])
    })

    it('the account is in the menu once, as My Account', async () => {
        const wrapper = await open(true)
        const texts = wrapper.findAll('.menu-item').map((item) => item.text())
        expect(texts.filter((text) => /account/i.test(text))).toEqual(['My Account'])
    })

    it('a click opens the dashboard and closes the menu', async () => {
        const wrapper = await open(true)
        await at(navigationItems(wrapper), 0).trigger('click')
        expect(router.push).toHaveBeenCalledWith('/dashboard')
        expect(wrapper.find('.dropdown-menu').classes()).not.toContain('show')
    })

    it('marks the Dashboard item as the current page on /dashboard only', async () => {
        const elsewhere = await open(true)
        expect(navigationItems(elsewhere)[0]?.attributes('aria-current')).toBeUndefined()

        // By the route, not the spelling of the address (/Dashboard/ is the same page).
        route.path = '/Dashboard/'
        route.name = 'Dashboard'
        const onDashboard = await open(true)
        expect(navigationItems(onDashboard)[0]?.attributes('aria-current')).toBe('page')
    })
})
