import { flushPromises, mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import RegisterForm from '@/components/auth/RegisterForm.vue'
import en from '@/locales/en'

// The provider buttons of the `oauth` module under the registration form: a click asks for the
// consent first.
const api = vi.hoisted(() => ({
    registerEmail: vi.fn(),
    registerPhoneStart: vi.fn(),
    registerPhoneConfirm: vi.fn(),
    registerPhoneComplete: vi.fn(),
    sessionCheck: vi.fn(),
    getOAuthProviders: vi.fn(),
}))
vi.mock('@/utils/api', () => ({ authApi: api }))
const completeSignIn = vi.hoisted(() => vi.fn())
vi.mock('@/composables/useCompleteSignIn', () => ({
    useCompleteSignIn: (onSignedIn: () => void) => (user: unknown) => {
        completeSignIn(user)
        onSignedIn()
    },
}))

const mountForm = (phoneSms: boolean) =>
    mount(RegisterForm, {
        props: { phoneSms },
        global: { plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })] },
        attachTo: document.body,
    })
type Wrapper = ReturnType<typeof mountForm>
const mounted: Wrapper[] = []

beforeEach(() => {
    vi.clearAllMocks()
    api.getOAuthProviders.mockResolvedValue({
        data: { status: 'ok', providers: ['google'] },
        error: null,
    })
})

afterEach(() => {
    while (mounted.length > 0) mounted.pop()?.unmount()
})

const track = (wrapper: Wrapper): Wrapper => {
    mounted.push(wrapper)
    return wrapper
}

describe('RegisterForm, OAuth and the consent', () => {
    it('the provider buttons are there at once; without consent no redirect', async () => {
        const wrapper = track(mountForm(true))
        await flushPromises()
        const provider = wrapper.find('.social-buttons a, .social-buttons button')
        expect(provider.exists()).toBe(true)

        const before = window.location.href
        await provider.trigger('click')
        expect(window.location.href).toBe(before)
        expect(wrapper.text()).toContain(en.auth.errorTerms)
    })
})
