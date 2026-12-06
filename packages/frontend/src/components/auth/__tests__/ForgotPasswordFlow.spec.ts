import { flushPromises, mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ForgotPasswordFlow from '../ForgotPasswordFlow.vue'
import en from '../../../locales/en'
import { setAuthMethodsForTest } from '@/composables/useAuthMethods'

// feat-351 (Р1): the reset by SMS is offered only with an SMS provider.
const { forgotPasswordMock, startPhonePasswordResetMock } = vi.hoisted(() => ({
    forgotPasswordMock: vi.fn(),
    startPhonePasswordResetMock: vi.fn(),
}))
vi.mock('@/utils/api', () => ({
    authApi: {
        forgotPassword: forgotPasswordMock,
        startPhonePasswordReset: startPhonePasswordResetMock,
    },
}))

const mountFlow = (identifier: string) =>
    mount(ForgotPasswordFlow, {
        props: { identifier, step: 'email' },
        global: { plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })] },
    })

const submit = async (wrapper: ReturnType<typeof mountFlow>) => {
    await wrapper.get('button.auth-button').trigger('click')
    await flushPromises()
}

beforeEach(() => {
    vi.clearAllMocks()
    startPhonePasswordResetMock.mockResolvedValue({
        data: { status: 'success', message: 'sent', challengeId: 'c-1' },
        error: null,
    })
})

describe('ForgotPasswordFlow and the phone capabilities', () => {
    it('with SMS: a number starts the reset by SMS', async () => {
        setAuthMethodsForTest({ phonePasswordLogin: true, phoneSms: true })
        const wrapper = mountFlow('+380671234567')
        expect(wrapper.get('label[for="forgot-identifier"]').text()).toBe(en.auth.identifier)
        await submit(wrapper)
        expect(startPhonePasswordResetMock).toHaveBeenCalledOnce()
    })

    it('sign-in by number without SMS: the number is told the reset is not available here', async () => {
        setAuthMethodsForTest({ phonePasswordLogin: true, phoneSms: false })
        const wrapper = mountFlow('+380671234567')
        expect(wrapper.get('label[for="forgot-identifier"]').text()).toBe(en.auth.email)
        await submit(wrapper)
        expect(startPhonePasswordResetMock).not.toHaveBeenCalled()
        expect(wrapper.get('#forgot-identifier-error').text()).toBe(en.auth.phoneResetUnavailable)
    })

    it('no phone at all: a number is not an email', async () => {
        setAuthMethodsForTest({ phonePasswordLogin: false, phoneSms: false })
        const wrapper = mountFlow('+380671234567')
        await submit(wrapper)
        expect(startPhonePasswordResetMock).not.toHaveBeenCalled()
        expect(wrapper.get('#forgot-identifier-error').text()).toBe(en.auth.errorEmailInvalid)
    })
})

// feat-352 (Р2): the reset by SMS takes a number only in the international format.
describe('ForgotPasswordFlow and the number format', () => {
    it('a number without "+" gets the hint and starts nothing', async () => {
        setAuthMethodsForTest({ phonePasswordLogin: true, phoneSms: true })
        const wrapper = mountFlow('0671234567')
        await submit(wrapper)
        expect(startPhonePasswordResetMock).not.toHaveBeenCalled()
        expect(wrapper.get('#forgot-identifier-error').text()).toBe(en.auth.phoneInternationalHint)
    })
})
