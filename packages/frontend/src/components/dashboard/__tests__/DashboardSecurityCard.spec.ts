import { flushPromises, mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import en from '@/locales/en'
import { at } from '../../../__tests__/at'

// feat-303 (Р13): the security card of the dashboard — the active sessions, the authenticator app
// and the passkeys, each read from the account API with its own skeleton, error and retry.

const account = vi.hoisted(() => ({ listSessions: vi.fn() }))
const mfa = vi.hoisted(() => ({ status: vi.fn() }))
const passkey = vi.hoisted(() => ({ list: vi.fn() }))
vi.mock('@/utils/api', () => ({ accountApi: account, mfaApi: mfa, passkeyApi: passkey }))

const { default: DashboardSecurityCard } = await import('../DashboardSecurityCard.vue')

const RouterLink = { props: ['to'], template: '<a :href="to"><slot /></a>' }

const session = (id: string, current = false) => ({ id, current })

const sessions = (count: number, nextCursor: string | null = null) => ({
    data: {
        status: 'success',
        current: count > 0 ? session('s0', true) : null,
        others: Array.from({ length: Math.max(count - 1, 0) }, (_, i) => session(`s${i + 1}`)),
        nextCursor,
    },
    error: null,
})

const mfaStatus = (over: Record<string, unknown> = {}) => ({
    data: {
        status: 'success',
        totp: { enabled: false, createdAt: null },
        passkeys: 0,
        recoveryCodesRemaining: 0,
        recoveryContact: true,
        stepUpProofs: ['password'],
        recovery: null,
        staffFactor: null,
        ...over,
    },
    error: null,
})

const passkeyList = (count: number) => ({
    data: {
        status: 'success',
        passkeys: Array.from({ length: count }, (_, i) => ({
            id: String(i + 1),
            name: `Key ${i}`,
        })),
    },
    error: null,
})

const failure = (transportCode = 500) => ({
    data: null,
    error: { transportCode, clientCode: null, message: 'x' },
})

const mountCard = () =>
    mount(DashboardSecurityCard, {
        global: {
            plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })],
            stubs: { RouterLink },
        },
    })

const byId = (wrapper: ReturnType<typeof mountCard>, id: string) =>
    wrapper.find(`[data-testid="dashboard-security-${id}"]`)

beforeEach(() => {
    vi.clearAllMocks()
    account.listSessions.mockResolvedValue(sessions(3))
    mfa.status.mockResolvedValue(mfaStatus({ totp: { enabled: true, createdAt: 'x' } }))
    passkey.list.mockResolvedValue(passkeyList(2))
})

describe('DashboardSecurityCard', () => {
    it('shows skeletons in a busy region while the three requests are on the way', () => {
        account.listSessions.mockReturnValue(new Promise(() => {}))
        mfa.status.mockReturnValue(new Promise(() => {}))
        passkey.list.mockReturnValue(new Promise(() => {}))
        const wrapper = mountCard()

        const loading = wrapper.findAll('[aria-busy="true"]')
        expect(loading).toHaveLength(3)
        for (const region of loading) expect(region.find('.ui-skeleton').exists()).toBe(true)
        // feat-306: one status says the card is loading; two said the same text twice.
        const status = wrapper.findAll('[role="status"]')
        expect(status).toHaveLength(1)
        expect(at(status, 0).text()).toBe(en.dashboard.security.loading)
        expect(wrapper.find('[data-testid="dashboard-card-security"] h2').text()).toBe('Security')
    })

    it('counts the active sessions and leads to the sessions section', async () => {
        const wrapper = mountCard()
        await flushPromises()

        const row = byId(wrapper, 'sessions')
        expect(row.text()).toContain('Active sessions')
        expect(row.text()).toContain('3')
        expect(row.attributes('href')).toBe('/account#sessions')
        expect(account.listSessions).toHaveBeenCalledWith()
    })

    it('marks the count as "at least" when the sessions go on past the first page', async () => {
        account.listSessions.mockResolvedValue(sessions(50, 'cursor'))
        const wrapper = mountCard()
        await flushPromises()
        expect(byId(wrapper, 'sessions').text()).toContain('50+')
    })

    it('shows the authenticator app and the passkeys, leading to the security section', async () => {
        const wrapper = mountCard()
        await flushPromises()

        const totp = byId(wrapper, 'totp')
        expect(totp.text()).toContain('Authenticator app')
        expect(totp.find('.ui-badge--success').text()).toBe('On')
        expect(totp.attributes('href')).toBe('/account#security')

        const passkeys = byId(wrapper, 'passkeys')
        expect(passkeys.text()).toContain('Passkeys')
        expect(passkeys.text()).toContain('2')
        expect(passkeys.attributes('href')).toBe('/account#security')
        expect(byId(wrapper, 'empty').exists()).toBe(false)
    })

    it('an app without passkeys: the app is on, the passkeys read "None"', async () => {
        passkey.list.mockResolvedValue(passkeyList(0))
        const wrapper = mountCard()
        await flushPromises()
        expect(byId(wrapper, 'totp').find('.ui-badge--success').text()).toBe('On')
        expect(byId(wrapper, 'passkeys').find('.ui-badge--neutral').text()).toBe('None')
    })

    it('without a second factor: the empty state invites to set one up', async () => {
        mfa.status.mockResolvedValue(mfaStatus())
        passkey.list.mockResolvedValue(passkeyList(0))
        const wrapper = mountCard()
        await flushPromises()

        const empty = byId(wrapper, 'empty')
        expect(empty.find('h3').text()).toBe('No second factor yet')
        expect(empty.get('a').attributes('href')).toBe('/account#security')
        expect(byId(wrapper, 'totp').exists()).toBe(false)
        expect(byId(wrapper, 'passkeys').exists()).toBe(false)
        // The sessions stay.
        expect(byId(wrapper, 'sessions').exists()).toBe(true)
    })

    it('a failed sessions request shows an error with a retry; the factors still show', async () => {
        account.listSessions.mockResolvedValueOnce(failure())
        const wrapper = mountCard()
        await flushPromises()

        const error = byId(wrapper, 'sessions-error')
        expect(error.text()).toContain('Could not load the sessions.')
        expect(byId(wrapper, 'sessions').exists()).toBe(false)
        expect(byId(wrapper, 'totp').exists()).toBe(true)

        await error.get('button').trigger('click')
        await flushPromises()
        expect(account.listSessions).toHaveBeenCalledTimes(2)
        expect(byId(wrapper, 'sessions-error').exists()).toBe(false)
        expect(byId(wrapper, 'sessions').text()).toContain('3')
    })

    it('a failed MFA request shows an error with a retry; the sessions still show', async () => {
        mfa.status.mockResolvedValueOnce(failure(503))
        const wrapper = mountCard()
        await flushPromises()

        const error = byId(wrapper, 'mfa-error')
        expect(error.text()).toContain('Could not load the sign-in protection.')
        expect(byId(wrapper, 'sessions').exists()).toBe(true)

        await error.get('button').trigger('click')
        await flushPromises()
        expect(mfa.status).toHaveBeenCalledTimes(2)
        expect(byId(wrapper, 'totp').exists()).toBe(true)
    })

    // feat-309 (second review, item 4): the passkeys are a request of their own.
    it('a failed MFA request leaves the passkeys shown, and its retry reads only the MFA', async () => {
        mfa.status.mockResolvedValueOnce(failure(503))
        const wrapper = mountCard()
        await flushPromises()

        expect(byId(wrapper, 'mfa-error').exists()).toBe(true)
        expect(byId(wrapper, 'passkeys').text()).toContain('2')
        expect(byId(wrapper, 'empty').exists()).toBe(false)

        await byId(wrapper, 'mfa-error').get('button').trigger('click')
        await flushPromises()
        expect(passkey.list).toHaveBeenCalledOnce()
    })

    it('a failed passkeys request shows its own error and retry; the app still shows', async () => {
        passkey.list.mockResolvedValueOnce(failure())
        const wrapper = mountCard()
        await flushPromises()

        const error = byId(wrapper, 'passkeys-error')
        expect(error.text()).toContain('Could not load the passkeys.')
        expect(byId(wrapper, 'totp').find('.ui-badge--success').text()).toBe('On')
        expect(byId(wrapper, 'mfa-error').exists()).toBe(false)

        await error.get('button').trigger('click')
        await flushPromises()
        expect(passkey.list).toHaveBeenCalledTimes(2)
        expect(mfa.status).toHaveBeenCalledOnce()
        expect(byId(wrapper, 'passkeys').text()).toContain('2')
    })

    it('no empty state while one factor is unknown: the app off and the passkeys failed', async () => {
        mfa.status.mockResolvedValue(mfaStatus())
        passkey.list.mockResolvedValueOnce(failure())
        const wrapper = mountCard()
        await flushPromises()

        expect(byId(wrapper, 'empty').exists()).toBe(false)
        expect(byId(wrapper, 'totp').find('.ui-badge--neutral').text()).toBe('Off')
        expect(byId(wrapper, 'passkeys-error').exists()).toBe(true)
    })

    it('a request that throws is an error too, not an unhandled rejection', async () => {
        account.listSessions.mockRejectedValueOnce(new Error('network'))
        mfa.status.mockRejectedValueOnce(new Error('network'))
        passkey.list.mockRejectedValueOnce(new Error('network'))
        const wrapper = mountCard()
        await flushPromises()
        expect(byId(wrapper, 'sessions-error').exists()).toBe(true)
        expect(byId(wrapper, 'mfa-error').exists()).toBe(true)
        expect(byId(wrapper, 'passkeys-error').exists()).toBe(true)
    })

    // feat-306 review: a live region added together with its text is often not announced; the
    // region stays and only its text changes.
    it('keeps its one status region once both parts have loaded, empty', async () => {
        account.listSessions.mockReturnValue(new Promise(() => {}))
        const wrapper = mountCard()
        const before = wrapper.get('[role="status"]').element
        await flushPromises()
        expect(wrapper.get('[role="status"]').element).toBe(before) // still loading the sessions

        account.listSessions.mockResolvedValue(sessions(3))
        const loaded = mountCard()
        const region = loaded.get('[role="status"]').element
        await flushPromises()
        expect(loaded.findAll('[role="status"]')).toHaveLength(1)
        expect(loaded.get('[role="status"]').element).toBe(region)
        expect(loaded.get('[role="status"]').text()).toBe('')
        expect(loaded.find('[aria-busy="true"]').exists()).toBe(false)
    })

    // feat-306: an answer with an error is a failure whatever its body says.
    it('an answer with an error is an error even with a body', async () => {
        account.listSessions.mockResolvedValueOnce({ ...sessions(3), error: failure().error })
        mfa.status.mockResolvedValueOnce({ ...mfaStatus(), error: failure().error })
        const wrapper = mountCard()
        await flushPromises()
        expect(byId(wrapper, 'sessions-error').exists()).toBe(true)
        expect(byId(wrapper, 'mfa-error').exists()).toBe(true)
    })
})
