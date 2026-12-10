import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { createI18n } from 'vue-i18n'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import AccountSignInMethods from '@/components/account/AccountSignInMethods.vue'
import en from '@/locales/en'

// The sign-in methods section of the account page (the `oauth` module).

const { signInMethodsMock, unlinkSignInMethodMock } = vi.hoisted(() => ({
    signInMethodsMock: vi.fn(),
    unlinkSignInMethodMock: vi.fn(),
}))
vi.mock('@/utils/api', () => ({
    authApi: { signInMethods: signInMethodsMock, unlinkSignInMethod: unlinkSignInMethodMock },
}))
vi.mock('vue-router', () => ({
    useRoute: () => ({ path: '/account', fullPath: '/account', query: {}, hash: '' }),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}))

const methodsAnswer = (methods: Record<string, unknown>[], hasPassword = true) => ({
    data: { status: 'success', hasPassword, methods },
    error: null,
})

beforeEach(() => {
    signInMethodsMock.mockReset()
    unlinkSignInMethodMock.mockReset()
    signInMethodsMock.mockResolvedValue(methodsAnswer([]))
})

const mountSection = () =>
    mount(AccountSignInMethods, {
        global: {
            plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } }), createPinia()],
        },
    })

// feat-199 (security review 2026-11-12, M-2): the OAuth identities linked to the account can be
// seen and removed.
describe('AccountSignInMethods', () => {
    const GITHUB = { id: '31', provider: 'github', name: 'Jane', linkedAt: '2026-11-01T10:00:00Z' }
    const GOOGLE = { id: '32', provider: 'google', name: null, linkedAt: '2026-11-05T10:00:00Z' }

    const panel = async (methods: Record<string, unknown>[], hasPassword = true) => {
        signInMethodsMock.mockResolvedValue(methodsAnswer(methods, hasPassword))
        const wrapper = mountSection()
        await flushPromises()
        return wrapper.get('[data-testid="sign-in-methods"]')
    }

    it('says so when no other service is linked, and asks for no password', async () => {
        const section = await panel([])

        expect(section.text()).toContain('No other service is linked.')
        expect(section.findAll('li')).toHaveLength(0)
        expect(section.find('input[type="password"]').exists()).toBe(false)
    })

    it('lists the linked services by name, with the profile name when there is one', async () => {
        const section = await panel([GITHUB, GOOGLE])

        const items = section.findAll('li')
        expect(items).toHaveLength(2)
        expect(items[0]?.text()).toContain('GitHub')
        expect(items[0]?.text()).toContain('Jane')
        expect(items[1]?.text()).toContain('Google')
        expect(items[1]?.attributes('data-provider')).toBe('google')
    })

    // No password field; a refusal `reauth_required` opens ReauthDialog
    // (useReauth), and the same request goes again once after the step-up.
    it('removes a method and reads the list again', async () => {
        const section = await panel([GITHUB, GOOGLE])
        unlinkSignInMethodMock.mockResolvedValue({ data: { status: 'success' }, error: null })
        signInMethodsMock.mockResolvedValue(methodsAnswer([GOOGLE]))

        expect(section.find('input[type="password"]').exists()).toBe(false)
        await section.findAll('li button')[0]?.trigger('click')
        await flushPromises()

        expect(unlinkSignInMethodMock).toHaveBeenCalledWith({ id: '31' })
        expect(section.findAll('li')).toHaveLength(1)
        expect(section.text()).toContain('GitHub was removed')
    })

    it('a refusal reauth_required asks for the step-up and repeats once after it', async () => {
        const { reauthState } = await import('@/composables/useReauth')
        const section = await panel([GITHUB, GOOGLE])
        unlinkSignInMethodMock
            .mockResolvedValueOnce({
                data: {
                    status: 'error',
                    code: 'forbidden',
                    message: 'Confirm it is you',
                    reason: 'reauth_required',
                    details: { kind: 'reauth_required', proofs: ['password'] },
                },
                error: { message: 'Confirm it is you', transportCode: 403 },
            })
            .mockResolvedValueOnce({ data: { status: 'success' }, error: null })
        signInMethodsMock.mockResolvedValue(methodsAnswer([GOOGLE]))

        await section.findAll('li button')[0]?.trigger('click')
        await flushPromises()
        expect(reauthState.open).toBe(true)
        expect(reauthState.proofs).toEqual(['password'])
        reauthState.resolve?.(true)
        await flushPromises()

        expect(unlinkSignInMethodMock).toHaveBeenCalledTimes(2)
        expect(section.text()).toContain('GitHub was removed')
    })

    it('explains a refusal with reason last_sign_in_method and keeps the list', async () => {
        const section = await panel([GITHUB], false)
        unlinkSignInMethodMock.mockResolvedValue({
            data: {
                status: 'error',
                code: 'conflict',
                message: 'server words',
                reason: 'last_sign_in_method',
            },
            error: { message: 'server words' },
        })

        await section.get('li button').trigger('click')
        await flushPromises()

        expect(section.text()).toContain('Set a password before removing your last sign-in method')
        expect(section.findAll('li')).toHaveLength(1)
        expect(signInMethodsMock).toHaveBeenCalledTimes(1)
    })

    it('shows that the list could not be loaded', async () => {
        signInMethodsMock.mockResolvedValue({ data: null, error: { message: 'Network error' } })
        const wrapper = mountSection()
        await flushPromises()

        const section = wrapper.get('[data-testid="sign-in-methods"]')
        expect(section.text()).toContain('Network error')
        expect(section.text()).not.toContain('No other service is linked.')
    })
})

// The server closes the old session's sockets (4001) before the answer of the password
// change brings the renewed session. A token refresh started by that close would carry the old
// cookie, get 401 and sign the user out; the view holds it back for the whole request.
