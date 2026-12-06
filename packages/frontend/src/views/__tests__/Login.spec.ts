import { mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PRODUCT } from 'shared/product'
import en from '../../locales/en'
import { setAuthMethodsForTest } from '@/composables/useAuthMethods'
import UiIcon from '@/components/ui/UiIcon.vue'

// feat-352 (Р3), feat-353: the sign-in card has no logo text: it starts with the product name,
// and nothing is typed out.
vi.mock('@/stores/state', () => ({ useStateStore: () => ({ isMobile: false, isPWAMode: false }) }))
vi.mock('@/stores/user', () => ({ useUserStore: () => ({ hasUser: () => false }) }))
vi.mock('@/utils/event-bus', () => ({ useEventBus: () => ({ emit: vi.fn() }) }))
vi.mock('vue-router', () => ({
    useRoute: () => ({ name: 'Home', query: {}, meta: {} }),
    useRouter: () => ({ replace: vi.fn() }),
}))

const { default: Login } = await import('../Login.vue')

const mountLogin = () =>
    mount(Login, {
        global: {
            plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })],
            stubs: { AuthModals: true },
        },
    })

beforeEach(() => {
    vi.useFakeTimers()
    setAuthMethodsForTest({ phonePasswordLogin: true, phoneSms: true })
})

afterEach(() => {
    vi.useRealTimers()
})

describe('Login card', () => {
    it('starts with the product name: no logo text, no cursor', () => {
        const wrapper = mountLogin()
        const card = wrapper.get('[data-testid="login-card"]')

        expect(card.get('h1').text()).toBe(PRODUCT.name)
        expect(card.find('.logo').exists()).toBe(false)
        expect(card.find('.cursor').exists()).toBe(false)
    })

    it('stays so later', async () => {
        const wrapper = mountLogin()
        await vi.advanceTimersByTimeAsync(5000)

        expect(wrapper.find('.logo').exists()).toBe(false)
    })
})

// feat-354: each feature card carries the UiIcon that matches its title.
describe('Login feature cards', () => {
    it('draw a headset for Support, a user with a gear for Account, a phone for Notifications', () => {
        const cards = mountLogin().findAll('.feature-item')

        expect(
            cards.map((card) => [card.get('h3').text(), card.getComponent(UiIcon).props('name')]),
        ).toEqual([
            [en.login.featureSupportTitle, 'headset'],
            [en.login.featureAccountTitle, 'user-cog'],
            [en.login.featureNotificationsTitle, 'smartphone-notification'],
        ])
    })
})
