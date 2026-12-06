import { flushPromises, mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import RegisterForm from '../RegisterForm.vue'
import en from '../../../locales/en'

// feat-352 (Р2): the one registration form decides email or phone by what is typed.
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

async function fill(
    wrapper: Wrapper,
    values: Partial<{ identifier: string; agree: boolean; password: string }> = {},
) {
    const v = {
        identifier: 'jane@example.com',
        agree: true,
        password: 'secret-password-1',
        ...values,
    }
    await wrapper.get('#register-identifier').setValue(v.identifier)
    await wrapper.get('#register-name').setValue('Jane')
    await wrapper.get('#register-password').setValue(v.password)
    await wrapper.get('#register-password-confirm').setValue(v.password)
    await wrapper.get('input[type="checkbox"]').setValue(v.agree)
}
const submitButton = (wrapper: Wrapper) => wrapper.get('.register-form > button.auth-button')

const NOW = Date.now()
const started = {
    data: {
        status: 'success',
        challengeId: 'challenge-1',
        expiresAt: new Date(NOW + 600_000).toISOString(),
        resendAvailableAt: new Date(NOW + 60_000).toISOString(),
    },
    error: null,
}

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

describe('RegisterForm, email only (no SMS)', () => {
    it('asks for an email in an email field', () => {
        const wrapper = track(mountForm(false))
        expect(wrapper.get('label[for="register-identifier"]').text()).toBe(en.auth.email)
        expect(wrapper.get('#register-identifier').attributes('type')).toBe('email')
    })

    it('a number is not an email, and no code is asked for', async () => {
        const wrapper = track(mountForm(false))
        await fill(wrapper, { identifier: '+380671234567' })
        await submitButton(wrapper).trigger('click')
        await flushPromises()

        expect(wrapper.get('#register-identifier-error').text()).toBe(en.auth.errorEmailInvalid)
        expect(api.registerPhoneStart).not.toHaveBeenCalled()
        expect(api.registerEmail).not.toHaveBeenCalled()
    })
})

describe('RegisterForm with SMS', () => {
    it('asks for an email or a phone in a text field', () => {
        const wrapper = track(mountForm(true))
        expect(wrapper.get('label[for="register-identifier"]').text()).toBe(en.auth.identifier)
        expect(wrapper.get('#register-identifier').attributes('type')).toBe('text')
    })

    it('the button says what happens: create for an email, send a code for a number', async () => {
        const wrapper = track(mountForm(true))
        await wrapper.get('#register-identifier').setValue('jane@example.com')
        expect(submitButton(wrapper).text()).toBe(en.auth.createAccount)
        await wrapper.get('#register-identifier').setValue('+380671234567')
        expect(submitButton(wrapper).text()).toBe(en.auth.sendVerificationCode)
    })

    it('an email registers by email', async () => {
        api.registerEmail.mockResolvedValue({
            data: { status: 'success', message: 'Check your inbox' },
            error: null,
        })
        const wrapper = track(mountForm(true))
        await fill(wrapper)
        await submitButton(wrapper).trigger('click')
        await flushPromises()

        expect(api.registerEmail).toHaveBeenCalledWith({
            name: 'Jane',
            email: 'jane@example.com',
            password: 'secret-password-1',
        })
        expect(api.registerPhoneStart).not.toHaveBeenCalled()
        expect(wrapper.text()).toContain('Check your inbox')
    })

    it('a number without "+" gets the hint and sends nothing', async () => {
        const wrapper = track(mountForm(true))
        await fill(wrapper, { identifier: '0671234567' })
        await submitButton(wrapper).trigger('click')
        await flushPromises()

        expect(wrapper.get('#register-identifier-error').text()).toBe(
            en.auth.phoneInternationalHint,
        )
        expect(api.registerPhoneStart).not.toHaveBeenCalled()
    })

    it('a number: code, then the account at once; back keeps what was typed', async () => {
        api.registerPhoneStart.mockResolvedValue(started)
        api.registerPhoneConfirm.mockResolvedValue({ data: { status: 'success' }, error: null })
        api.registerPhoneComplete.mockResolvedValue({
            data: { status: 'success', user: { id: '7', name: 'Jane', phone: '+380671234567' } },
            error: null,
        })
        const wrapper = track(mountForm(true))
        await fill(wrapper, { identifier: '+380671234567' })
        await submitButton(wrapper).trigger('click')
        await flushPromises()

        expect(api.registerPhoneStart).toHaveBeenCalledWith({ phone: '+380671234567' })
        expect(wrapper.find('#register-phone-code').exists()).toBe(true)

        await wrapper.get('.auth-switch a').trigger('click')
        expect((wrapper.get('#register-identifier').element as HTMLInputElement).value).toBe(
            '+380671234567',
        )
        expect((wrapper.get('#register-name').element as HTMLInputElement).value).toBe('Jane')

        // The same number again: the code that was sent is asked for, no new SMS.
        await submitButton(wrapper).trigger('click')
        await flushPromises()
        expect(api.registerPhoneStart).toHaveBeenCalledTimes(1)

        await wrapper.get('#register-phone-code').setValue('123456')
        await wrapper.get('button.auth-button').trigger('click')
        await flushPromises()

        expect(api.registerPhoneComplete).toHaveBeenCalledWith({
            challengeId: 'challenge-1',
            name: 'Jane',
            password: 'secret-password-1',
        })
        expect(completeSignIn).toHaveBeenCalledOnce()
        expect(wrapper.emitted('signed-in')).toHaveLength(1)
    })

    it('a 422 from complete shows the field error on the form', async () => {
        api.registerPhoneStart.mockResolvedValue(started)
        api.registerPhoneConfirm.mockResolvedValue({ data: { status: 'success' }, error: null })
        api.registerPhoneComplete.mockResolvedValue({
            data: {
                status: 'error',
                code: 'validation_failed',
                message: 'Validation failed',
                details: {
                    kind: 'validation',
                    messages: [],
                    issues: [{ path: 'password', message: 'too weak' }],
                },
            },
            error: { transportCode: 422, message: 'Validation failed' },
        })
        const wrapper = track(mountForm(true))
        await fill(wrapper, { identifier: '+380671234567' })
        await submitButton(wrapper).trigger('click')
        await flushPromises()
        await wrapper.get('#register-phone-code').setValue('123456')
        await wrapper.get('button.auth-button').trigger('click')
        await flushPromises()

        expect(wrapper.get('#register-password-error').text()).toBe('too weak')
    })

    it('409: offers the sign-in with the number', async () => {
        api.registerPhoneStart.mockResolvedValue(started)
        api.registerPhoneConfirm.mockResolvedValue({ data: { status: 'success' }, error: null })
        api.registerPhoneComplete.mockResolvedValue({
            data: { status: 'error', code: 'conflict', message: 'Phone already exist' },
            error: { transportCode: 409, message: 'Phone already exist' },
        })
        api.sessionCheck.mockResolvedValue({
            data: null,
            error: { transportCode: 401, message: '' },
        })
        const wrapper = track(mountForm(true))
        await fill(wrapper, { identifier: '+380671234567' })
        await submitButton(wrapper).trigger('click')
        await flushPromises()
        await wrapper.get('#register-phone-code').setValue('123456')
        await wrapper.get('button.auth-button').trigger('click')
        await flushPromises()

        expect(wrapper.emitted('account-exists')).toEqual([['+380671234567']])
    })
})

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
