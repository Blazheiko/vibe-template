import { flushPromises, mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import LoginForm, { resetPageLoadAsk } from '../auth/LoginForm.vue'
import en from '../../locales/en'
import { setAuthMethodsForTest } from '@/composables/useAuthMethods'

// The second step of a password sign-in lives only
// in memory. After a reload the form asks POST /auth/mfa/state before a new sign-in and, for a
// ticket of this browser, shows the second step again instead of the password form.

const { mfaStateMock, mfaVerifyMock, loginMock } = vi.hoisted(() => ({
    mfaStateMock: vi.fn(),
    mfaVerifyMock: vi.fn(),
    loginMock: vi.fn(),
}))

vi.mock('@/utils/api', () => ({
    authApi: {
        getOAuthProviders: vi.fn().mockResolvedValue({ data: null, error: null }),
        mfaState: mfaStateMock,
        mfaVerify: mfaVerifyMock,
        mfaWebauthnOptions: vi.fn(),
        login: loginMock,
    },
}))
vi.mock('@/composables/usePasskeys', () => ({
    passkeysSupported: () => Promise.resolve(false),
    passkeyAutofillSupported: () => Promise.resolve(false),
    usePasskey: vi.fn(),
}))
vi.mock('@/composables/useCompleteSignIn', () => ({ useCompleteSignIn: () => vi.fn() }))
vi.mock('@/stores/user', () => ({ useUserStore: () => ({ setRecovery: vi.fn() }) }))
const route = vi.hoisted(() => ({ query: {} }))
vi.mock('vue-router', () => ({ useRoute: () => route }))

const mountForm = (active = true) =>
    mount(LoginForm, {
        props: { notice: '', identifier: '', password: '', active },
        global: { plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })] },
    })

beforeEach(() => {
    // The backend signs in by number and sends SMS.
    setAuthMethodsForTest({ phonePasswordLogin: true, phoneSms: true })
    // Each test is a new page load of the sign-in page.
    resetPageLoadAsk('/login')
    route.query = {}
})

afterEach(() => {
    vi.clearAllMocks()
})

describe('LoginForm after a reload', () => {
    it('a ticket of this browser: the second step comes back with its methods', async () => {
        mfaStateMock.mockResolvedValue({
            data: { status: 'mfa_required', methods: ['totp', 'recovery_code'] },
            error: null,
        })
        const wrapper = mountForm()
        await flushPromises()
        expect(mfaStateMock).toHaveBeenCalledTimes(1)
        expect(wrapper.find('[data-testid="mfa-challenge"]').exists()).toBe(true)
        expect(wrapper.find('#login-password').exists()).toBe(false)
        expect(wrapper.find('[data-testid="mfa-use-recovery"]').exists()).toBe(true)
        // An open ticket: nothing sent until a code is given.
        expect(mfaVerifyMock).not.toHaveBeenCalled()
    })

    it('a completing ticket: the form continues it at once', async () => {
        mfaStateMock.mockResolvedValue({
            data: { status: 'mfa_required', methods: ['totp', 'recovery_code'], completing: true },
            error: null,
        })
        mfaVerifyMock.mockResolvedValue({
            data: { status: 'success', user: { id: '1', name: 'U', email: 'u@example.test' } },
            error: null,
        })
        const wrapper = mountForm()
        await flushPromises()
        expect(mfaVerifyMock).toHaveBeenCalledWith({ method: 'continue' })
        expect(wrapper.find('[data-testid="mfa-challenge"]').exists()).toBe(true)
    })

    it('no ticket (or an error): the password form', async () => {
        mfaStateMock.mockResolvedValueOnce({ data: { status: 'none' }, error: null })
        const wrapper = mountForm()
        await flushPromises()
        expect(wrapper.find('#login-password').exists()).toBe(true)
        expect(wrapper.find('[data-testid="mfa-challenge"]').exists()).toBe(false)

        mfaStateMock.mockResolvedValueOnce({ data: null, error: { message: 'offline' } })
        const offline = mountForm()
        await flushPromises()
        expect(offline.find('#login-password').exists()).toBe(true)
    })

    it('a hidden modal asks nothing until it is shown', async () => {
        mfaStateMock.mockResolvedValue({ data: { status: 'none' }, error: null })
        const wrapper = mountForm(false)
        await flushPromises()
        expect(mfaStateMock).not.toHaveBeenCalled()
        await wrapper.setProps({ active: true })
        await flushPromises()
        expect(mfaStateMock).toHaveBeenCalledTimes(1)
    })
})

describe('LoginForm after a sign-out within the app', () => {
    it('a page loaded elsewhere (e.g. /account) never asks, even when the app goes to /login', async () => {
        resetPageLoadAsk('/account')
        mountForm()
        await flushPromises()
        expect(mfaStateMock).not.toHaveBeenCalled()
    })

    it('asks for a ticket once per page load, not on a later visit of the sign-in page', async () => {
        mfaStateMock.mockResolvedValue({ data: { status: 'none' }, error: null })
        mountForm().unmount()
        await flushPromises()
        mountForm()
        await flushPromises()
        expect(mfaStateMock).toHaveBeenCalledOnce()
    })
})

// An OAuth return shows the second step
// from the query at once; after a reload of that page (or the reload of `account_changed`) the
// ticket may be finishing, and the page-load answer makes the form continue it.
describe('LoginForm on an OAuth return (?mfa=required)', () => {
    it('a reload while the ticket is finishing: the form continues it', async () => {
        route.query = { mfa: 'required', methods: 'totp,recovery_code' }
        mfaStateMock.mockResolvedValue({
            data: { status: 'mfa_required', methods: ['totp', 'recovery_code'], completing: true },
            error: null,
        })
        mfaVerifyMock.mockResolvedValue({
            data: { status: 'success', user: { id: '1', name: 'U', email: 'u@example.test' } },
            error: null,
        })
        const wrapper = mountForm()
        // The form is up from the query before the answer.
        expect(wrapper.find('[data-testid="mfa-challenge"]').exists()).toBe(true)
        await flushPromises()
        expect(mfaStateMock).toHaveBeenCalledTimes(1)
        expect(mfaVerifyMock).toHaveBeenCalledTimes(1)
        expect(mfaVerifyMock).toHaveBeenCalledWith({ method: 'continue' })
    })

    it('an open ticket: the form stays, nothing is sent until a proof is given', async () => {
        route.query = { mfa: 'required', methods: 'totp,recovery_code' }
        mfaStateMock.mockResolvedValue({
            data: { status: 'mfa_required', methods: ['totp', 'recovery_code'] },
            error: null,
        })
        const wrapper = mountForm()
        await flushPromises()
        expect(mfaStateMock).toHaveBeenCalledTimes(1)
        expect(mfaVerifyMock).not.toHaveBeenCalled()
        expect(wrapper.find('[data-testid="mfa-challenge"]').exists()).toBe(true)
    })
})

// The identifier field follows the backend's sign-in by number, not its SMS.
describe('LoginForm and the phone capabilities', () => {
    const label = (wrapper: ReturnType<typeof mountForm>) =>
        wrapper.get('label[for="login-identifier"]').text()
    const submitWith = async (wrapper: ReturnType<typeof mountForm>, identifier: string) => {
        await wrapper.setProps({ identifier, password: 'secret-password-1' })
        await wrapper.get('button.auth-button').trigger('click')
        await flushPromises()
    }

    beforeEach(() => {
        mfaStateMock.mockResolvedValue({ data: { status: 'none' }, error: null })
        loginMock.mockResolvedValue({ data: null, error: { message: 'nope', transportCode: 401 } })
    })

    it.each([
        [{ phonePasswordLogin: true, phoneSms: true }, true],
        [{ phonePasswordLogin: true, phoneSms: false }, true],
        [{ phonePasswordLogin: false, phoneSms: false }, false],
    ])('%j: a number is offered and accepted: %s', async (methods, accepted) => {
        setAuthMethodsForTest(methods)
        const wrapper = mountForm()
        await flushPromises()

        expect(label(wrapper)).toBe(accepted ? en.auth.identifier : en.auth.email)
        await submitWith(wrapper, '+380671234567')
        expect(loginMock).toHaveBeenCalledTimes(accepted ? 1 : 0)
        const error = wrapper.find('#login-identifier-error')
        expect(error.exists() ? error.text() : null).toBe(
            accepted ? null : en.auth.errorEmailInvalid,
        )
    })

    it('updates the label when the answer comes, keeping what was typed', async () => {
        setAuthMethodsForTest({ phonePasswordLogin: false, phoneSms: false })
        const wrapper = mountForm()
        await wrapper.setProps({ identifier: 'typed@example.com' })
        expect(label(wrapper)).toBe(en.auth.email)

        setAuthMethodsForTest({ phonePasswordLogin: true, phoneSms: false })
        await flushPromises()

        expect(label(wrapper)).toBe(en.auth.identifier)
        expect((wrapper.get('#login-identifier').element as HTMLInputElement).value).toBe(
            'typed@example.com',
        )
    })
})

// A number only in the international format, as registration takes it.
describe('LoginForm and the number format', () => {
    beforeEach(() => {
        mfaStateMock.mockResolvedValue({ data: { status: 'none' }, error: null })
        loginMock.mockResolvedValue({ data: null, error: { message: 'nope', transportCode: 401 } })
        setAuthMethodsForTest({ phonePasswordLogin: true, phoneSms: true })
    })

    it('a number without "+" gets the hint and is not sent', async () => {
        const wrapper = mountForm()
        await flushPromises()
        await wrapper.setProps({ identifier: '0671234567', password: 'secret-password-1' })
        await wrapper.get('button.auth-button').trigger('click')
        await flushPromises()

        expect(loginMock).not.toHaveBeenCalled()
        expect(wrapper.get('#login-identifier-error').text()).toBe(en.auth.phoneInternationalHint)
    })

    it('a text with a number in it is not a number', async () => {
        const wrapper = mountForm()
        await flushPromises()
        await wrapper.setProps({ identifier: 'call 0671234567', password: 'secret-password-1' })
        await wrapper.get('button.auth-button').trigger('click')
        await flushPromises()

        expect(loginMock).not.toHaveBeenCalled()
        expect(wrapper.get('#login-identifier-error').text()).toBe(en.auth.errorIdentifierInvalid)
    })
})

describe('LoginForm error texts (feat-446)', () => {
    const submit = async (): Promise<string> => {
        mfaStateMock.mockResolvedValue({ data: { status: 'none' }, error: null })
        const wrapper = mountForm()
        await flushPromises()
        await wrapper.setProps({ identifier: 'jane@example.com', password: 'secret-password-1' })
        await wrapper.get('button.auth-button').trigger('click')
        await flushPromises()
        return wrapper.get('.form-error').text()
    }

    it('a network failure (no answer, no code) shows the generic text', async () => {
        loginMock.mockResolvedValue({
            data: null,
            error: { message: 'Network error', transportCode: 0 },
        })
        expect(await submit()).toBe(en.errors.generic)
    })

    it('a 422 validation_failed shows the text of its code', async () => {
        loginMock.mockResolvedValue({
            data: {
                status: 'error',
                code: 'validation_failed',
                message: 'Validation failure',
                details: { kind: 'validation', messages: ['identifier is required'] },
            },
            error: { code: 'validation_failed', message: 'Validation failure', transportCode: 422 },
        })
        expect(await submit()).toBe(en.errors.code.validation_failed)
    })

    it('a CSRF refusal shows the text of its reason', async () => {
        loginMock.mockResolvedValue({
            data: {
                status: 'error',
                code: 'csrf_invalid',
                message: 'Invalid CSRF token',
                reason: 'origin_mismatch',
            },
            error: { code: 'csrf_invalid', message: 'Invalid CSRF token', transportCode: 403 },
        })
        expect(await submit()).toBe(en.errors.reason.origin_mismatch)
    })
})
