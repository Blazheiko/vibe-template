import { mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PRODUCT } from 'shared/product'
import en from '../../locales/en'
import { setAuthMethodsForTest } from '@/composables/useAuthMethods'

// feat-352 (Р3): the logo of the sign-in page is shown whole on the first render, without the
// typewriter and its cursor.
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

describe('Login logo', () => {
    it('shows the whole logo text at once, without a cursor', () => {
        const wrapper = mountLogin()

        expect(wrapper.get('.logo').text()).toBe(PRODUCT.logoText)
        expect(wrapper.find('.cursor').exists()).toBe(false)
        expect(wrapper.get('.logo').classes()).not.toContain('typing-complete')
    })

    it('does not change it later', async () => {
        const wrapper = mountLogin()
        await vi.advanceTimersByTimeAsync(5000)

        expect(wrapper.get('.logo').text()).toBe(PRODUCT.logoText)
    })
})
