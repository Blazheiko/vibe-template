import { flushPromises, mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import UserAccount from '../UserAccount.vue'
import en from '../../locales/en'
import { at } from '../../__tests__/at'
import { setAuthMethodsForTest } from '@/composables/useAuthMethods'

const {
    currentUser,
    resendOAuthEmailLinkMock,
    resendVerificationEmailMock,
    signInMethodsMock,
    unlinkSignInMethodMock,
} = vi.hoisted(() => {
    const currentUser: { value: Record<string, unknown> } = {
        value: { id: '1', name: 'Jane', email: 'jane@example.com' },
    }
    return {
        currentUser,
        resendOAuthEmailLinkMock: vi.fn(),
        resendVerificationEmailMock: vi.fn(),
        signInMethodsMock: vi.fn(),
        unlinkSignInMethodMock: vi.fn(),
    }
})

// feat-232: the profile and its save queue. The queue itself is tested in useProfileSave.spec.ts;
// here it only records what the page asks it to send.
const JANE = {
    name: 'Jane',
    preferences: {
        locale: null as string | null,
        timeZone: null as string | null,
        theme: 'dark' as string | null,
        colorTheme: null as string | null,
        fontSize: null as number | null,
    },
    revision: '3',
}
// Reactive, as the store is: a profile from a WS event or another answer reaches the page.
const profileState = await vi.hoisted(async () => {
    const { ref } = await import('vue')
    return {
        profile: ref<Record<string, unknown> | null>(null),
        change: vi.fn(),
    }
})
vi.mock('@/composables/useProfileSave', async () => {
    const { computed, ref } = await import('vue')
    return {
        useProfileSave: () => ({
            change: profileState.change,
            ownerId: () => '1',
            shown: computed(() => profileState.profile.value),
            lastFailure: ref(null),
            saving: ref(false),
        }),
    }
})

// feat-233: the session list has its own spec (ActiveSessions.spec.ts).
// feat-256: the sign-in security section ends a recovery session through the session lifecycle
// (tested in SignInSecurity.spec.ts and useSessionLifecycle.spec.ts).
vi.mock('@/composables/useSessionLifecycle', () => ({
    useSessionLifecycle: () => ({ finishRecovery: vi.fn() }),
}))

vi.mock('@/components/account/ActiveSessions.vue', () => ({
    default: { name: 'ActiveSessions', template: '<section id="sessions" />' },
}))

vi.mock('@/utils/api', () => ({
    avatarApi: { upload: vi.fn(), delete: vi.fn() },
    // feat-245: the sign-in security section reads its state; tested in SignInSecurity.spec.ts.
    mfaApi: { status: vi.fn(() => Promise.resolve({ data: null, error: null })) },
    authApi: {
        changePassword: vi.fn(),
        resendVerificationEmail: resendVerificationEmailMock,
        startPhoneLink: vi.fn(),
        confirmPhoneLink: vi.fn(),
        startEmailLink: vi.fn(),
        resendOAuthEmailLink: resendOAuthEmailLinkMock,
        signInMethods: signInMethodsMock,
        unlinkSignInMethod: unlinkSignInMethodMock,
    },
    pushSubscriptionApi: { testPush: vi.fn() },
    // feat-236: the notification preferences on the page (own spec).
    notificationsApi: {
        getPreferences: vi.fn(() =>
            Promise.resolve({ data: { status: 'success', preferences: [] }, error: null }),
        ),
        updatePreference: vi.fn(),
    },
}))
vi.mock('@/stores/user', () => ({
    useUserStore: () => ({
        get user() {
            return currentUser.value
        },
        get profile() {
            return profileState.profile.value
        },
        setUser: vi.fn(),
        // feat-247: the staff MFA notice of the security section.
        isStaff: () => false,
    }),
}))
// feat-247: `?reason=…#security` of the admin area; none here.
const routerPush = vi.hoisted(() => vi.fn())
vi.mock('vue-router', () => ({
    useRoute: () => ({ path: '/account', fullPath: '/account', query: {}, hash: '' }),
    useRouter: () => ({ push: routerPush, replace: vi.fn() }),
}))
vi.mock('@/stores/state', () => ({
    useStateStore: () => ({
        darkMode: true,
        theme: 'dark',
        fontSize: 16,
        timeZone: null,
        setDevicePreference: vi.fn(),
    }),
}))
vi.mock('@/stores/push', () => ({
    usePushStore: () => ({
        isSubscribedToPush: false,
        ensurePushSubscriptionsLoaded: vi.fn().mockResolvedValue(undefined),
        ensureNotificationPermission: vi.fn(),
        subscribeToPush: vi.fn(),
        unsubscribeFromPush: vi.fn(),
    }),
}))
const ws = vi.hoisted(() => ({
    calls: [] as string[],
    websocketOpen: vi.fn(),
    suspendReconnect: vi.fn(),
    resumeReconnect: vi.fn(),
    emit: vi.fn(),
}))
vi.mock('@/composables/useWebSocketConnection', () => ({
    useWebSocketConnection: () => ({
        websocketOpen: ws.websocketOpen,
        suspendReconnect: ws.suspendReconnect,
        resumeReconnect: ws.resumeReconnect,
    }),
}))
vi.mock('@/utils/event-bus', () => ({ useEventBus: () => ({ emit: ws.emit, on: vi.fn() }) }))

const methodsAnswer = (methods: Record<string, unknown>[], hasPassword = true) => ({
    data: { status: 'success', hasPassword, methods },
    error: null,
})

beforeEach(() => {
    // feat-351: the backend signs in by number and sends SMS.
    setAuthMethodsForTest({ phonePasswordLogin: true, phoneSms: true })
    profileState.profile.value = structuredClone(JANE)
    signInMethodsMock.mockReset()
    unlinkSignInMethodMock.mockReset()
    // No linked sign-in method unless a test says otherwise.
    signInMethodsMock.mockResolvedValue(methodsAnswer([]))
})

const mountAccount = () =>
    mount(UserAccount, {
        global: {
            plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })],
            stubs: { AvatarEditorModal: true },
        },
    })

// F4 (feat-068): a password manager and the browser decide what to fill, and whether to offer
// to save, from `autocomplete` and `name`. Without them the current password can be offered as
// the new one, or the new one overwrite the saved one.
describe('UserAccount password fields', () => {
    const passwordInputs = () => mountAccount().findAll('input[type="password"]')

    // feat-245 (Р3): no current-password field in the forms any more: a step-up (ReauthDialog)
    // confirms the change. The change-password form keeps the new password and its repeat.
    it('has only the new password and its repeat', () => {
        expect(passwordInputs()).toHaveLength(2)
    })

    it('tells the browser both are new passwords', () => {
        expect(passwordInputs().map((input) => input.attributes('autocomplete'))).toEqual([
            'new-password',
            'new-password',
        ])
    })

    it('gives every password input a name', () => {
        for (const input of passwordInputs()) {
            expect(input.attributes('name')).toBeTruthy()
        }
        const names = passwordInputs().map((input) => input.attributes('name'))
        expect(new Set(names).size).toBe(names.length)
    })

    it('labels the contact fields for the browser as well', () => {
        const wrapper = mountAccount()

        expect(wrapper.find('input[type="email"]').attributes('autocomplete')).toBe('email')
        expect(wrapper.find('input[type="email"]').attributes('name')).toBeTruthy()
        expect(wrapper.find('input[autocomplete="tel"]').exists()).toBe(true)
    })

    // feat-351 (Р1): linking a phone sends a code; without an SMS provider it is not offered.
    it('offers no phone linking without SMS, the email linking stays', () => {
        setAuthMethodsForTest({ phonePasswordLogin: true, phoneSms: false })
        const wrapper = mountAccount()

        expect(wrapper.find('input[autocomplete="tel"]').exists()).toBe(false)
        expect(wrapper.find('input[name="phone-country"]').exists()).toBe(false)
        expect(wrapper.find('input[type="email"]').exists()).toBe(true)
    })
})

// feat-097: an account created through GitHub, GitLab or Facebook has no email until its owner
// confirms the provider's address.
describe('UserAccount email awaiting confirmation', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        currentUser.value = { id: '2', name: 'Octo', email: null, phone: null }
    })

    const pending = (wrapper: ReturnType<typeof mountAccount>) => wrapper.find('.pending-email')

    it('is shown for an account with neither an email nor a phone', () => {
        expect(pending(mountAccount()).text()).toContain(en.account.emailVerification.pending)
    })

    it('is not shown for an account with an email or a phone-only account', () => {
        currentUser.value = { id: '1', name: 'Jane', email: 'jane@example.com' }
        expect(pending(mountAccount()).exists()).toBe(false)
        currentUser.value = { id: '3', name: 'Phone', email: null, phone: '+15550000000' }
        expect(pending(mountAccount()).exists()).toBe(false)
    })

    it('sends the link again', async () => {
        resendOAuthEmailLinkMock.mockResolvedValueOnce({
            data: { status: 'success', message: 'sent' },
            error: null,
        })
        const wrapper = mountAccount()
        await pending(wrapper).find('button').trigger('click')
        await flushPromises()

        expect(resendOAuthEmailLinkMock).toHaveBeenCalledOnce()
        expect(wrapper.text()).toContain(en.account.emailVerification.pendingSent)
    })

    it.each([
        [400, 'no_pending_email', en.account.emailVerification.noPendingEmail],
        [409, undefined, en.account.emailVerification.pendingConflict],
    ])('explains a %i refusal', async (status, reason, text) => {
        resendOAuthEmailLinkMock.mockResolvedValueOnce({
            data: {
                status: 'error',
                code: status === 409 ? 'conflict' : 'bad_request',
                message: 'refused',
                ...(reason === undefined ? {} : { reason }),
            },
            error: { message: 'refused', transportCode: status },
        })
        const wrapper = mountAccount()
        await pending(wrapper).find('button').trigger('click')
        await flushPromises()

        expect(wrapper.text()).toContain(text)
    })
})

// feat-199 (security review 2026-11-12, M-2): the OAuth identities linked to the account can be
// seen and removed.
describe('UserAccount sign-in methods', () => {
    const GITHUB = { id: '31', provider: 'github', name: 'Jane', linkedAt: '2026-11-01T10:00:00Z' }
    const GOOGLE = { id: '32', provider: 'google', name: null, linkedAt: '2026-11-05T10:00:00Z' }

    const panel = async (methods: Record<string, unknown>[], hasPassword = true) => {
        signInMethodsMock.mockResolvedValue(methodsAnswer(methods, hasPassword))
        const wrapper = mountAccount()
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

    // feat-245 (Р3): no password field; a refusal `reauth_required` opens ReauthDialog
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
        const wrapper = mountAccount()
        await flushPromises()

        const section = wrapper.get('[data-testid="sign-in-methods"]')
        expect(section.text()).toContain('Network error')
        expect(section.text()).not.toContain('No other service is linked.')
    })
})

// feat-221: the server closes the old session's sockets (4001) before the answer of the password
// change brings the renewed session. A token refresh started by that close would carry the old
// cookie, get 401 and sign the user out; the view holds it back for the whole request.
describe('UserAccount password change and the WebSocket', () => {
    const NEW_PASSWORD = 'new-secret-456'

    const submitPasswordChange = async () => {
        const wrapper = mountAccount()
        const inputs = wrapper.findAll('input[type="password"]')
        await inputs[0]?.setValue(NEW_PASSWORD)
        await inputs[1]?.setValue(NEW_PASSWORD)
        // feat-286: by its text, not by a class (the section's buttons are UiButton now).
        const button = wrapper
            .findAll('button')
            .find((candidate) => candidate.text() === en.account.security.updatePassword)
        await button?.trigger('click')
        await flushPromises()
    }

    beforeEach(async () => {
        ws.calls.length = 0
        for (const name of ['websocketOpen', 'suspendReconnect', 'resumeReconnect'] as const) {
            ws[name].mockReset()
            ws[name].mockImplementation(() => {
                ws.calls.push(name)
            })
        }
        ws.emit.mockReset()
        const { authApi } = await import('@/utils/api')
        vi.mocked(authApi.changePassword).mockReset()
    })

    const answer = async (result: unknown) => {
        const { authApi } = await import('@/utils/api')
        vi.mocked(authApi.changePassword).mockImplementation(() => {
            ws.calls.push('request')
            return Promise.resolve(result as never)
        })
    }

    it('holds the reconnect back for the request and opens the socket of the renewed session', async () => {
        await answer({
            data: {
                status: 'success',
                sessionRenewed: true,
                csrfToken: 'c'.repeat(43),
                wsUrl: 'wss://x/ws',
                wsToken: 'renewed-ws-token',
            },
            error: null,
        })

        await submitPasswordChange()

        expect(ws.calls).toEqual([
            'suspendReconnect',
            'request',
            'websocketOpen',
            'resumeReconnect',
        ])
        expect(ws.websocketOpen).toHaveBeenCalledWith('wss://x/ws', 'renewed-ws-token')
    })

    it('resumes the reconnect when the session was not renewed', async () => {
        await answer({ data: { status: 'success', sessionRenewed: false }, error: null })

        await submitPasswordChange()

        expect(ws.calls).toEqual(['suspendReconnect', 'request', 'resumeReconnect'])
        expect(ws.emit).toHaveBeenCalledWith('init_app')
    })

    it('resumes the reconnect when the password change fails', async () => {
        await answer({
            data: {
                status: 'error',
                code: 'bad_request',
                message: 'Current password is incorrect',
            },
            error: {
                code: 'bad_request',
                transportCode: 400,
                message: 'Current password is incorrect',
            },
        })

        await submitPasswordChange()

        expect(ws.calls).toEqual(['suspendReconnect', 'request', 'resumeReconnect'])
        expect(ws.websocketOpen).not.toHaveBeenCalled()
    })
})

// feat-232 T13: the profile form sends only what changed; the settings save through the queue.
describe('UserAccount profile form and settings', () => {
    beforeEach(() => {
        profileState.profile.value = structuredClone(JANE)
        currentUser.value = { id: '1', name: 'Jane', email: 'jane@example.com' }
        profileState.change.mockReset()
        profileState.change.mockResolvedValue({
            status: 'saved',
            profile: profileState.profile.value,
        })
    })

    it('shows the saved name, the browser language and the browser zone', () => {
        const wrapper = mountAccount()
        const form = wrapper.find('[data-testid="profile-form"]')

        expect((form.find('input[name="profile-name"]').element as HTMLInputElement).value).toBe(
            'Jane',
        )
        expect(
            (form.find('select[name="profile-locale"]').element as HTMLSelectElement).value,
        ).toBe('')
        expect(
            (form.find('select[name="profile-time-zone"]').element as HTMLSelectElement).value,
        ).toBe('')
    })

    it('sends only the changed fields', async () => {
        const wrapper = mountAccount()
        const form = wrapper.find('[data-testid="profile-form"]')

        await form.find('select[name="profile-locale"]').setValue('uk')
        await form.find('form').trigger('submit')
        await flushPromises()

        expect(profileState.change).toHaveBeenCalledExactlyOnceWith({ locale: 'uk' })
    })

    it('sends a trimmed new name and a chosen zone, and UTC is on the list', async () => {
        const wrapper = mountAccount()
        const form = wrapper.find('[data-testid="profile-form"]')
        const zones = form.findAll('select[name="profile-time-zone"] option')
        expect(zones.map((option) => option.attributes('value'))).toContain('UTC')

        await form.find('input[name="profile-name"]').setValue('  Ann  ')
        await form.find('select[name="profile-time-zone"]').setValue('UTC')
        await form.find('form').trigger('submit')
        await flushPromises()

        expect(profileState.change).toHaveBeenCalledWith({ name: 'Ann', timeZone: 'UTC' })
    })

    it('narrows the zones to the search', async () => {
        const wrapper = mountAccount()
        const form = wrapper.find('[data-testid="profile-form"]')

        await form.find('input[name="profile-time-zone-search"]').setValue('new york')

        const values = form
            .findAll('select[name="profile-time-zone"] option')
            .map((option) => option.attributes('value'))
        expect(values).toEqual(['', 'America/New_York'])
    })

    it('an empty name is refused before any request', async () => {
        const wrapper = mountAccount()
        const form = wrapper.find('[data-testid="profile-form"]')

        await form.find('input[name="profile-name"]').setValue('   ')
        await form.find('form').trigger('submit')
        await flushPromises()

        expect(profileState.change).not.toHaveBeenCalled()
        expect(form.find('[data-testid="profile-name-error"]').text()).toBe('Enter a name')
    })

    it('shows the server validation error next to the name field', async () => {
        profileState.change.mockResolvedValue({
            status: 'failed',
            kind: 'validation',
            message: 'Validation failed',
            messages: ['name must be free of control characters and line breaks'],
            reason: undefined,
        })
        const wrapper = mountAccount()
        const form = wrapper.find('[data-testid="profile-form"]')

        await form.find('input[name="profile-name"]').setValue('Bad name')
        await form.find('form').trigger('submit')
        await flushPromises()

        expect(form.find('[data-testid="profile-name-error"]').text()).toBe(
            'name must be free of control characters and line breaks',
        )
    })

    it('a rate limit has its own message', async () => {
        profileState.change.mockResolvedValue({
            status: 'failed',
            kind: 'rate_limited',
            message: 'Too many profile changes.',
            messages: [],
            reason: undefined,
        })
        const wrapper = mountAccount()
        const form = wrapper.find('[data-testid="profile-form"]')

        await form.find('select[name="profile-locale"]').setValue('pl')
        await form.find('form').trigger('submit')
        await flushPromises()

        expect(form.text()).toContain('Too many changes. Try again in a few minutes.')
    })

    it('"Same as the system" sends theme: null; a color and its default go through the queue', async () => {
        const wrapper = mountAccount()
        const panel = wrapper.find('[data-testid="preferences"]')

        await panel.find('input[name="theme"][value="system"]').setValue(true)
        await panel.find('[data-color-theme="mint"]').trigger('click')
        await panel.find('[data-testid="color-theme-default"]').trigger('click')

        expect(profileState.change.mock.calls.map((call) => call[0])).toEqual([
            { theme: null },
            { colorTheme: 'mint' },
            { colorTheme: null },
        ])
    })

    it('labels the groups "Mode" and "Palette"; a swatch takes its colour from CSS (feat-294)', () => {
        const panel = mountAccount().find('[data-testid="preferences"]')

        expect(panel.findAll('legend').map((legend) => legend.text())).toEqual(['Mode', 'Palette'])
        const mint = panel.find('[data-color-theme="mint"]')
        expect(mint.text()).toBe('Mint')
        // data-theme only on the inner swatch, so the button keeps the surface of the page (Р3).
        expect(mint.attributes('data-theme')).toBeUndefined()
        expect(mint.attributes('style')).toBeUndefined()
        expect(mint.find('.theme-swatch').attributes('data-theme')).toBe('mint')
    })

    it('the font size slider waits for the final value', async () => {
        const wrapper = mountAccount()
        const panel = wrapper.find('[data-testid="preferences"]')

        await panel.find('input[name="font-size"]').setValue('18')

        expect(profileState.change).toHaveBeenCalledWith(
            { fontSize: 18 },
            { delayMs: expect.any(Number) as number },
        )
        const delay = (
            at(profileState.change.mock.calls, 0, 'change call')[1] as { delayMs: number }
        ).delayMs
        expect(delay).toBeGreaterThanOrEqual(500)
        expect(delay).toBeLessThanOrEqual(800)
    })
})

// Review 2026-11-19, items 2 and 3.
describe('UserAccount profile form: each field on its own', () => {
    const form = (wrapper: ReturnType<typeof mountAccount>) =>
        wrapper.find('[data-testid="profile-form"]')
    const nameInput = (wrapper: ReturnType<typeof mountAccount>) =>
        form(wrapper).find('input[name="profile-name"]')

    beforeEach(() => {
        currentUser.value = { id: '1', name: 'Jane', email: 'jane@example.com' }
        profileState.profile.value = structuredClone(JANE)
        profileState.change.mockReset()
    })

    it('a language changed in another tab is shown and not sent back with the name', async () => {
        profileState.change.mockResolvedValue({ status: 'saved', profile: JANE })
        const wrapper = mountAccount()
        await nameInput(wrapper).setValue('New name')

        // Another tab set the language; the event reached this page.
        profileState.profile.value = {
            ...JANE,
            preferences: { ...JANE.preferences, locale: 'uk' },
            revision: '4',
        }
        await flushPromises()
        expect(
            (form(wrapper).find('select[name="profile-locale"]').element as HTMLSelectElement)
                .value,
        ).toBe('uk')

        await form(wrapper).find('form').trigger('submit')
        await flushPromises()

        expect(profileState.change).toHaveBeenCalledExactlyOnceWith({ name: 'New name' })
    })

    it('text typed while the save is under way is kept after its answer', async () => {
        let answer: (value: unknown) => void = () => undefined
        profileState.change.mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    answer = resolve
                }),
        )
        const wrapper = mountAccount()
        await nameInput(wrapper).setValue('First')
        await form(wrapper).find('form').trigger('submit')
        await nameInput(wrapper).setValue('Second')

        const saved = { ...JANE, name: 'First', revision: '4' }
        profileState.profile.value = saved
        answer({ status: 'saved', profile: saved })
        await flushPromises()

        expect((nameInput(wrapper).element as HTMLInputElement).value).toBe('Second')

        profileState.change.mockResolvedValue({ status: 'saved', profile: saved })
        await form(wrapper).find('form').trigger('submit')
        await flushPromises()
        expect(profileState.change).toHaveBeenLastCalledWith({ name: 'Second' })
    })

    it('a field saved as it was sent follows the profile again', async () => {
        profileState.change.mockImplementation(() => {
            profileState.profile.value = { ...JANE, name: 'Ann', revision: '4' }
            return Promise.resolve({ status: 'saved', profile: profileState.profile.value })
        })
        const wrapper = mountAccount()
        await nameInput(wrapper).setValue('Ann')
        await form(wrapper).find('form').trigger('submit')
        await flushPromises()

        profileState.profile.value = { ...JANE, name: 'Renamed elsewhere', revision: '5' }
        await flushPromises()

        expect((nameInput(wrapper).element as HTMLInputElement).value).toBe('Renamed elsewhere')
    })
})

// feat-298 (stories 56–59): the page is a profile head and sections, with a section navigation.
describe('UserAccount layout', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        currentUser.value = { id: '1', name: 'Jane', email: 'jane@example.com' }
    })

    it('is headed by the name of the user, with the email under it', () => {
        const wrapper = mountAccount()
        const head = wrapper.get('[data-testid="account-profile"]')
        expect(head.get('h1').text()).toBe('Jane')
        expect(head.text()).toContain('jane@example.com')
    })

    it('links every section from the section navigation', () => {
        const wrapper = mountAccount()
        const nav = wrapper.get('nav[aria-label="Account sections"]')
        const links = nav.findAll('a')
        expect(links.map((link) => link.attributes('href'))).toEqual([
            '#profile',
            '#password',
            '#security',
            '#sessions',
            '#sign-in-methods',
            '#contacts',
            '#appearance',
            '#push',
            '#notifications',
        ])
        for (const link of links) {
            expect(wrapper.find(link.attributes('href')!).exists()).toBe(true)
        }
        expect(links[0]?.text()).toBe(en.account.profile.title)
    })

    it('moves to a section through the router, so the page scrolls to it', async () => {
        const wrapper = mountAccount()
        await wrapper.get('nav a[href="#sessions"]').trigger('click')
        expect(routerPush).toHaveBeenCalledWith({ hash: '#sessions' })
    })

    it('shows an unconfirmed email as a badge with the resend action', async () => {
        currentUser.value = {
            id: '1',
            name: 'Jane',
            email: 'jane@example.com',
            emailVerified: false,
        }
        resendVerificationEmailMock.mockResolvedValueOnce({
            data: { status: 'success', message: 'Verification email sent' },
            error: null,
        })
        const wrapper = mountAccount()
        const status = wrapper.get('[data-testid="email-status"]')
        expect(status.get('.ui-badge').text()).toBe(en.account.emailVerification.notVerified)
        expect(status.get('.ui-badge').classes()).toContain('ui-badge--warning')

        await status.get('button').trigger('click')
        await flushPromises()
        expect(resendVerificationEmailMock).toHaveBeenCalledOnce()
        expect(wrapper.text()).toContain(en.account.emailVerification.success)
    })

    it('shows a confirmed email as a badge without an action', () => {
        currentUser.value = {
            id: '1',
            name: 'Jane',
            email: 'jane@example.com',
            emailVerified: true,
        }
        const status = mountAccount().get('[data-testid="email-status"]')
        expect(status.get('.ui-badge').text()).toBe(en.account.emailVerification.verified)
        expect(status.get('.ui-badge').classes()).toContain('ui-badge--success')
        expect(status.find('button').exists()).toBe(false)
    })
})
