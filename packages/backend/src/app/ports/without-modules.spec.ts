import { afterEach, describe, expect, it, vi } from 'vitest'
import { uid } from '../../test-support/ids.js'

// The base with no module in the `ports` slot (a project of the `base` profile): what each port
// leaves when nothing fills it. With the modules the same paths are covered by the tests of the
// claim, the logout, the second sign-in step, the notifications and the sign-in methods.

const mocks = vi.hoisted(() => {
    const tokenRepository = () => ({
        invalidatePendingByUserId: vi.fn(() => Promise.resolve(0)),
        deleteExpiredBatch: vi.fn(() => Promise.resolve(0)),
        countExpired: vi.fn(() => Promise.resolve(0)),
    })
    return {
        userRepository: { update: vi.fn() },
        emailVerificationRepository: tokenRepository(),
        emailLinkVerificationRepository: tokenRepository(),
        passwordResetRepository: tokenRepository(),
        smsAuthChallengeRepository: { invalidatePendingForPhoneFlow: vi.fn() },
        totpFactorRepository: {
            deleteByUserId: vi.fn(() => Promise.resolve(false)),
            findByUserId: vi.fn(() => Promise.resolve(undefined)),
        },
        recoveryCodeRepository: { deleteByUserId: vi.fn(() => Promise.resolve(0)) },
        webauthnCredentialRepository: {
            deleteAllOfUser: vi.fn(() => Promise.resolve(0)),
            countByUserId: vi.fn(() => Promise.resolve(0)),
        },
        findPreferences: vi.fn(() => Promise.resolve([])),
        insert: vi.fn(() => Promise.resolve(41n)),
        publishToUser: vi.fn(() => Promise.resolve(undefined)),
    }
})

vi.mock('#app/ports/index.js', () => ({
    modulePorts: [],
    moduleTokenRepositories: () => [],
    signInMethodSources: () => [],
    notificationChannels: () => [],
}))
vi.mock('#app/shared/user/user-repository.js', () => ({
    userRepository: mocks.userRepository,
}))
vi.mock('#app/shared/auth/email-verification-repository.js', () => ({
    emailVerificationRepository: mocks.emailVerificationRepository,
}))
vi.mock('#app/shared/auth/email-link-verification-repository.js', () => ({
    emailLinkVerificationRepository: mocks.emailLinkVerificationRepository,
}))
vi.mock('#app/shared/auth/password-reset-repository.js', () => ({
    passwordResetRepository: mocks.passwordResetRepository,
}))
vi.mock('#app/shared/auth/sms-auth-challenge-repository.js', () => ({
    smsAuthChallengeRepository: mocks.smsAuthChallengeRepository,
}))
vi.mock('#app/shared/auth/totp-factor-repository.js', () => ({
    totpFactorRepository: mocks.totpFactorRepository,
}))
vi.mock('#app/shared/auth/recovery-code-repository.js', () => ({
    recoveryCodeRepository: mocks.recoveryCodeRepository,
}))
vi.mock('#app/shared/auth/webauthn-credential-repository.js', () => ({
    webauthnCredentialRepository: mocks.webauthnCredentialRepository,
}))
vi.mock('#app/features/notifications/notification-repository.js', () => ({
    notificationRepository: { insert: mocks.insert },
}))
vi.mock('#app/features/notifications/notification-preference-repository.js', () => ({
    notificationPreferenceRepository: { findByUserId: mocks.findPreferences },
}))
vi.mock('#app/services/communication/user-event-bus.js', () => ({
    userEventBus: { publishToUser: mocks.publishToUser },
}))
vi.mock('#vendor/utils/session/redis-session-storage.js', () => ({ destroyAllSessions: vi.fn() }))

const { allTokenRepositories, claimLocked } =
    await import('#app/features/auth/account-claim-service.js')
const { signInCapability } = await import('#app/shared/auth/sign-in-capability.js')
const { notificationService } = await import('#app/features/notifications/notification-service.js')

type UserRow = Parameters<typeof claimLocked>[1]
const user = (over: Partial<UserRow> = {}): UserRow =>
    ({
        id: uid(7),
        email: 'jane@example.com',
        emailVerifiedAt: null,
        password: 'hash',
        phone: null,
        sessionToken: 'token',
        role: 'user',
        ...over,
    }) as unknown as UserRow
const TX = { transaction: true } as never

afterEach(() => {
    vi.clearAllMocks()
})

describe('without modules', () => {
    it('a claim retires the base token tables and reports no OAuth link or push subscription', async () => {
        mocks.userRepository.update.mockImplementation((id: bigint, data: Partial<UserRow>) =>
            Promise.resolve({ ...user(), id, ...data }),
        )

        const outcome = await claimLocked(TX, user())

        expect(allTokenRepositories()).toEqual([
            mocks.emailVerificationRepository,
            mocks.emailLinkVerificationRepository,
            mocks.passwordResetRepository,
        ])
        for (const repository of [
            mocks.emailVerificationRepository,
            mocks.emailLinkVerificationRepository,
            mocks.passwordResetRepository,
        ]) {
            expect(repository.invalidatePendingByUserId).toHaveBeenCalledWith(uid(7), TX)
        }
        expect(outcome.effects).toEqual({
            passwordCleared: true,
            phoneRemoved: false,
            oauthRemoved: [],
            pushSubscriptionsRemoved: 0,
            mfaRemoved: false,
        })
    })

    it('the ways in are the password and the passkeys only', async () => {
        await expect(signInCapability(user(), TX)).resolves.toMatchObject({ canSignIn: true })
        await expect(signInCapability(user({ password: null }), TX)).resolves.toMatchObject({
            canSignIn: false,
        })
        // A removal of a link that cannot exist leaves nothing below zero.
        await expect(signInCapability(user(), TX, { removeLinks: 1 })).resolves.toMatchObject({
            canSignIn: true,
        })
        mocks.webauthnCredentialRepository.countByUserId.mockResolvedValueOnce(1)
        await expect(signInCapability(user({ password: null }), TX)).resolves.toMatchObject({
            canSignIn: true,
        })
    })

    it('a notification is stored and signalled, with no push and no preferences read', async () => {
        const outcome = await notificationService.deliver(uid(7), 'security.new_sign_in', {
            device: 'Chrome on macOS',
        })

        expect(outcome).toEqual({ valid: true, id: 41n, signalled: true, pushed: true })
        expect(mocks.publishToUser).toHaveBeenCalledOnce()
        expect(mocks.findPreferences).not.toHaveBeenCalled()
    })
})
