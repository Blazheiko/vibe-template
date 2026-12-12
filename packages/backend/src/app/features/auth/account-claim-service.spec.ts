import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeEmail, type NormalizedEmail } from '#app/shared/domain/email.js'
import type { SessionToken } from '#app/shared/domain/secrets.js'
import { uid } from '../../../test-support/ids.js'

// The claim of an account whose address was never verified. Here: what it writes and
// retires, on the transaction the caller hands it. Atomicity and the row lock are proved
// against PostgreSQL (*.pg.test.ts).

const mocks = vi.hoisted(() => {
    const tokenRepository = () => ({ invalidatePendingByUserId: vi.fn() })
    return {
        userRepository: { update: vi.fn() },
        emailVerificationRepository: tokenRepository(),
        emailLinkVerificationRepository: tokenRepository(),
        passwordResetRepository: tokenRepository(),
        oauthLinkVerificationRepository: tokenRepository(),
        oauthAccountRepository: { deleteByUserId: vi.fn() },
        pushSubscriptionRepository: { deleteByUserId: vi.fn() },
        smsAuthChallengeRepository: { invalidatePendingForPhoneFlow: vi.fn() },
        totpFactorRepository: { deleteByUserId: vi.fn(() => Promise.resolve(false)) },
        recoveryCodeRepository: { deleteByUserId: vi.fn(() => Promise.resolve(0)) },
        webauthnCredentialRepository: { deleteAllOfUser: vi.fn(() => Promise.resolve(0)) },
        destroyAllSessions: vi.fn(() => Promise.resolve({ deleted: 0, complete: true })),
        logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
        closeUserConnections: vi.fn(() => 0),
    }
})

// Two modules in the `ports` slot (app/ports), standing for oauth and push.
vi.mock('#app/ports/index.js', async () =>
    (await import('../../../test-support/fake-module-ports.js')).fakeModulePorts(mocks),
)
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
vi.mock('#vendor/utils/session/redis-session-storage.js', () => ({
    destroyAllSessions: mocks.destroyAllSessions,
}))
vi.mock('#app/shared/auth/ws-session-revocation.js', () => ({
    wsSessionRevocation: { closeUserConnections: mocks.closeUserConnections },
}))
vi.mock('nanoid', () => ({ nanoid: () => 'rotated-token' }))
vi.mock('#logger', () => ({ default: mocks.logger }))

const TX = { transaction: true } as never
const PHONE = '+380501234567'

const {
    allTokenRepositories,
    addressMatches,
    claimEvent,
    claimLocked,
    destroySessionsQuietly,
    invalidatePendingPhoneChallenges,
} = await import('./account-claim-service.js')

type UserRow = Parameters<typeof claimLocked>[1]

const user = (over: Partial<UserRow> = {}): UserRow =>
    ({
        id: 5n,
        name: 'Jane',
        email: 'jane@example.com' as NormalizedEmail,
        emailVerifiedAt: null,
        password: 'attacker-hash',
        phone: PHONE,
        sessionToken: 'old-token',
        ...over,
    }) as UserRow

const TOKEN_REPOSITORIES = [
    mocks.emailVerificationRepository,
    mocks.emailLinkVerificationRepository,
    mocks.passwordResetRepository,
    mocks.oauthLinkVerificationRepository,
]

function expectNothingTakenAway(): void {
    expect(mocks.oauthAccountRepository.deleteByUserId).not.toHaveBeenCalled()
    expect(mocks.pushSubscriptionRepository.deleteByUserId).not.toHaveBeenCalled()
    for (const repository of TOKEN_REPOSITORIES) {
        expect(repository.invalidatePendingByUserId).not.toHaveBeenCalled()
    }
    expect(mocks.smsAuthChallengeRepository.invalidatePendingForPhoneFlow).not.toHaveBeenCalled()
}

beforeEach(() => {
    mocks.userRepository.update.mockImplementation((id: bigint, data: Partial<UserRow>) =>
        Promise.resolve({ ...user(), id, ...data }),
    )
})

afterEach(() => {
    vi.resetAllMocks()
})

describe('addressMatches', () => {
    it.each([
        ['the same address', 'jane@example.com', 'jane@example.com', true],
        ['another case and spaces', ' Jane@Example.COM ', 'jane@example.com', true],
        ['another address', 'jane@example.com', 'john@example.com', false],
        ['no address on the account', null, 'jane@example.com', false],
    ])('%s → %s', (_n, email, proven, expected) => {
        // A stored address the old code may have written unnormalized: addressMatches normalizes it.
        expect(
            addressMatches(
                user({ email: email as NormalizedEmail | null }),
                normalizeEmail(proven),
            ),
        ).toBe(expected)
    })

    // feat-271 (T34): the proven address is normalized before it gets here.
    it('takes the proven address only as a NormalizedEmail', () => {
        const typeCases = (): unknown[] => [
            // @ts-expect-error a raw address could differ from the stored one only by case
            addressMatches(user({}), 'Jane@Example.com'),
        ]
        expect(typeof typeCases).toBe('function')
    })
})

describe('claimLocked', () => {
    it('a verified account without a new password: nothing changes', async () => {
        const verified = user({ emailVerifiedAt: new Date() })

        const outcome = await claimLocked(TX, verified)

        expect(outcome).toEqual({
            claimed: false,
            user: verified,
            previousSessionToken: 'old-token',
            effects: null,
        })
        expect(mocks.userRepository.update).not.toHaveBeenCalled()
        expectNothingTakenAway()
    })

    it('a verified account with a new password: only the password and the session token', async () => {
        const verified = user({ emailVerifiedAt: new Date() })

        const outcome = await claimLocked(TX, verified, { newPasswordHash: 'new-hash' })

        expect(mocks.userRepository.update).toHaveBeenCalledTimes(1)
        expect(mocks.userRepository.update).toHaveBeenCalledWith(
            5n,
            { password: 'new-hash', sessionToken: 'rotated-token' },
            TX,
        )
        expect(outcome.claimed).toBe(false)
        expect(outcome.previousSessionToken).toBe('old-token')
        expect(outcome.user).toMatchObject({ password: 'new-hash', sessionToken: 'rotated-token' })
        // The phone, the links and the subscriptions belong to the verified owner.
        expectNothingTakenAway()
    })

    // What the claim took away, from the row before it and the rows it deleted.
    it('a claim reports what it took away, for the audit event', async () => {
        mocks.oauthAccountRepository.deleteByUserId.mockResolvedValueOnce(['google', 'github'])
        mocks.pushSubscriptionRepository.deleteByUserId.mockResolvedValueOnce(2)

        const outcome = await claimLocked(TX, user())

        expect(outcome.effects).toEqual({
            passwordCleared: true,
            phoneRemoved: true,
            oauthRemoved: ['google', 'github'],
            pushSubscriptionsRemoved: 2,
            mfaRemoved: false,
        })
        expect(claimEvent(outcome)).toEqual([
            {
                action: 'auth.account.claimed',
                targetId: '5',
                targetUserId: uid(5),
                input: outcome.effects,
            },
        ])
        expect(claimEvent({ ...outcome, claimed: false })).toEqual([])
    })

    it('an unverified account is claimed: everything set up before the proof goes', async () => {
        const outcome = await claimLocked(TX, user())

        expect(mocks.userRepository.update).toHaveBeenCalledTimes(1)
        expect(mocks.userRepository.update).toHaveBeenCalledWith(
            5n,
            {
                emailVerifiedAt: expect.any(Date),
                password: null,
                phone: null,
                sessionToken: 'rotated-token',
            },
            TX,
        )
        expect(mocks.oauthAccountRepository.deleteByUserId).toHaveBeenCalledWith(5n, TX)
        expect(mocks.pushSubscriptionRepository.deleteByUserId).toHaveBeenCalledWith(5n, TX)
        for (const repository of TOKEN_REPOSITORIES) {
            expect(repository.invalidatePendingByUserId).toHaveBeenCalledWith(5n, TX)
        }
        expect(mocks.smsAuthChallengeRepository.invalidatePendingForPhoneFlow).toHaveBeenCalledWith(
            PHONE,
            'reset_phone',
            TX,
        )
        expect(mocks.smsAuthChallengeRepository.invalidatePendingForPhoneFlow).toHaveBeenCalledWith(
            PHONE,
            'link_phone',
            TX,
        )
        expect(outcome.claimed).toBe(true)
        expect(outcome.previousSessionToken).toBe('old-token')
        expect(outcome.user).toMatchObject({
            password: null,
            phone: null,
            sessionToken: 'rotated-token',
        })
        expect(outcome.user.emailVerifiedAt).toBeInstanceOf(Date)
    })

    it('an unverified account claimed by a reset gets the new password', async () => {
        await claimLocked(TX, user(), { newPasswordHash: 'new-hash' })

        expect(mocks.userRepository.update).toHaveBeenCalledWith(
            5n,
            expect.objectContaining({ password: 'new-hash', phone: null }),
            TX,
        )
        expect(mocks.oauthAccountRepository.deleteByUserId).toHaveBeenCalledWith(5n, TX)
    })

    it.each([
        ['no phone', null],
        ['an empty phone', ''],
    ])('with %s there are no phone challenges to retire', async (_n, phone) => {
        await claimLocked(TX, user({ phone }))

        expect(
            mocks.smsAuthChallengeRepository.invalidatePendingForPhoneFlow,
        ).not.toHaveBeenCalled()
        expect(mocks.oauthAccountRepository.deleteByUserId).toHaveBeenCalledWith(5n, TX)
    })

    it.each([
        ['an unverified', null],
        ['a verified', new Date()],
    ])('%s account that disappeared under the update throws (rolls back)', async (_n, at) => {
        mocks.userRepository.update.mockResolvedValue(undefined)

        await expect(
            claimLocked(TX, user({ emailVerifiedAt: at }), { newPasswordHash: 'h' }),
        ).rejects.toThrow('User disappeared during the claim')
        expectNothingTakenAway()
    })

    it('a failing step propagates, so the caller transaction rolls back', async () => {
        mocks.pushSubscriptionRepository.deleteByUserId.mockRejectedValue(new Error('db down'))

        await expect(claimLocked(TX, user())).rejects.toThrow('db down')
    })
})

describe('the token repositories a claim retires', () => {
    it('are all four one-time token tables', () => {
        expect(allTokenRepositories()).toEqual(TOKEN_REPOSITORIES)
    })
})

describe('invalidatePendingPhoneChallenges', () => {
    it('retires the reset and link challenges of the phone in the given transaction', async () => {
        await invalidatePendingPhoneChallenges(PHONE, TX)

        expect(mocks.smsAuthChallengeRepository.invalidatePendingForPhoneFlow.mock.calls).toEqual([
            [PHONE, 'reset_phone', TX],
            [PHONE, 'link_phone', TX],
        ])
    })
})

describe('destroySessionsQuietly', () => {
    it('deletes the sessions of the previous token', async () => {
        await destroySessionsQuietly('old-token' as SessionToken, uid(5))

        expect(mocks.destroyAllSessions).toHaveBeenCalledWith('old-token')
        expect(mocks.logger.warn).not.toHaveBeenCalled()
    })

    // Every caller has just rotated the sessionToken of this user.
    it('closes the WebSocket connections of the user, before the records are deleted', async () => {
        const order: string[] = []
        mocks.closeUserConnections.mockImplementation(() => {
            order.push('close sockets')
            return 1
        })
        mocks.destroyAllSessions.mockImplementation(() => {
            order.push('delete records')
            return Promise.resolve({ deleted: 1, complete: true })
        })

        await destroySessionsQuietly('old-token' as SessionToken, uid(5))

        expect(mocks.closeUserConnections).toHaveBeenCalledWith(5n)
        expect(order).toEqual(['close sockets', 'delete records'])
    })

    it('closes the connections even when the records cannot be deleted', async () => {
        mocks.destroyAllSessions.mockRejectedValue(new Error('redis down'))

        await destroySessionsQuietly('old-token' as SessionToken, uid(5))

        expect(mocks.closeUserConnections).toHaveBeenCalledWith(5n)
    })

    it('only logs a failure: the committed operation stands', async () => {
        const failure = new Error('redis down')
        mocks.destroyAllSessions.mockRejectedValue(failure)

        await expect(
            destroySessionsQuietly('old-token' as SessionToken, uid(5)),
        ).resolves.toBeUndefined()
        expect(mocks.logger.warn).toHaveBeenCalledWith(
            { err: failure, userId: '5' },
            'Previous sessions not deleted after a password reset',
        )
    })
})
