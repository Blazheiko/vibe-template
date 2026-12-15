import { uid } from '../../../test-support/ids.js'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// feat-198 (security review 2026-11-12, M-2): the notice that another provider's identity was
// linked to an account, by push and by mail.
const send = vi.hoisted(() => vi.fn())
const security = vi.hoisted(() => vi.fn())
const logger = vi.hoisted(() => ({ warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() }))
// The mail is enqueued (email.notice); the job itself is covered by queued-email-service.spec.ts.
vi.mock('#app/shared/notifications/queued-email-service.js', () => ({ enqueueEmailNotice: send }))
vi.mock('#app/features/notifications/user-notification-service.js', () => ({
    userNotificationService: { security },
}))
vi.mock('#vendor/utils/logger.js', () => ({ default: logger }))
vi.mock('#config/app.js', () => ({ default: { frontendUrl: 'https://app.example.com' } }))

const { notifySignInMethodAdded, renderSignInMethodAddedEmail } =
    await import('./sign-in-method-notice.js')

const notice = (over: Record<string, unknown> = {}) => ({
    userId: uid(5),
    email: 'owner@example.com',
    name: 'Account Owner',
    provider: 'github',
    providerName: 'Jane Doe',
    ...over,
})

// The mail is rendered with the title of the provider, the notice carries its id.
const mailInput = (over: Record<string, unknown> = {}) => ({
    name: 'Account Owner',
    providerTitle: 'GitHub',
    providerName: 'Jane Doe',
    ...over,
})

const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

beforeEach(() => {
    vi.clearAllMocks()
    send.mockResolvedValue('enqueued')
})

describe('notifySignInMethodAdded', () => {
    it('sends the push and mails the account address', async () => {
        await notifySignInMethodAdded(notice())
        await settle()

        expect(security).toHaveBeenCalledWith(5n, 'sign_in_method_added', { provider: 'github' })
        expect(send).toHaveBeenCalledTimes(1)
        expect(send).toHaveBeenCalledWith(
            expect.objectContaining({
                to: 'owner@example.com',
                subject: 'A new sign-in method was added to your account',
                text: expect.stringContaining('The GitHub account "Jane Doe" was linked to your'),
            }),
            { userId: 5n },
        )
    })

    it('a provider outside the catalog gets no notification, the mail still goes', async () => {
        await notifySignInMethodAdded(notice({ provider: 'myspace' }))
        await settle()

        expect(security).not.toHaveBeenCalled()
        expect(logger.error).toHaveBeenCalledWith(
            { provider: 'myspace' },
            'Sign-in method notice: a provider outside the catalog',
        )
        expect(send).toHaveBeenCalledTimes(1)
    })

    it.each([null, ''])('mails nothing to an account without an address (%j)', async (email) => {
        await notifySignInMethodAdded(notice({ email }))
        await settle()

        expect(security).toHaveBeenCalledWith(5n, 'sign_in_method_added', { provider: 'github' })
        expect(send).not.toHaveBeenCalled()
    })

    it('two identities of one provider linked in a row: two notices, none deduplicated', async () => {
        await notifySignInMethodAdded(notice({ providerName: 'Owner' }))
        await notifySignInMethodAdded(notice({ providerName: 'Somebody else' }))

        expect(send).toHaveBeenCalledTimes(2)
        for (const call of send.mock.calls) {
            expect(call[1]).not.toHaveProperty('dedupeKey')
        }
        expect(send.mock.calls[1]?.[0]).toMatchObject({
            text: expect.stringContaining('"Somebody else"') as unknown,
        })
    })

    it('does not reject when the notice cannot be enqueued; it is logged', async () => {
        send.mockRejectedValue(new Error('db down'))

        await expect(notifySignInMethodAdded(notice())).resolves.toBeUndefined()

        expect(logger.warn).toHaveBeenCalledWith(
            expect.objectContaining({ userId: '5' }),
            'Sign-in method added: the notice was not enqueued',
        )
    })
})

describe('renderSignInMethodAddedEmail', () => {
    it('names the provider and the profile, and says a password change does not remove it', () => {
        const mail = renderSignInMethodAddedEmail(mailInput())

        expect(mail.subject).toBe('A new sign-in method was added to your account')
        expect(mail.text).toContain('Account Owner')
        expect(mail.text).toContain('The GitHub account "Jane Doe" was linked to your')
        expect(mail.text).toContain(
            'If it was not you, remove it on the account page right away: this sign-in method keeps working after a password change.',
        )
        expect(mail.text).toContain('https://app.example.com/account')
        expect(mail.html).toContain('GitHub was linked to your account')
        expect(mail.html).toContain('https://app.example.com/account')
    })

    it.each([
        ['a URL', 'Sign in at https://evil.example/x'],
        ['a bare domain', 'visit evil.example now'],
        ['an address', 'help@evil.example'],
        ['a line break', 'Jane\nYour account is locked'],
        ['no name at all', null],
        ['a blank name', '   '],
    ])('does not quote a profile name with %s', (_, providerName) => {
        const mail = renderSignInMethodAddedEmail(mailInput({ providerName }))

        expect(mail.text).toContain('A GitHub account was linked to your')
        expect(mail.text).not.toContain('evil.example')
        expect(mail.text).not.toContain('locked')
        expect(mail.html).not.toContain('evil.example')
        expect(mail.html).not.toContain('locked')
    })

    it('escapes what it does quote', () => {
        const mail = renderSignInMethodAddedEmail(mailInput({ providerName: '<b>Jane & Co' }))

        expect(mail.html).not.toContain('<b>Jane')
        expect(mail.html).toContain('&lt;b&gt;Jane &amp; Co')
    })
})
