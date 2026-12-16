import { Result } from 'better-result'
import { uid } from '../../../test-support/ids.js'
import { createHmac } from 'node:crypto'
import { PENDING_SMS_CODE_HASH_PLACEHOLDER } from './sms-auth-challenge-constants.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { testProofHolder } from '../../../test-support/audit-actor.js'
import type { UserId } from '#app/shared/domain/ids.js'

const userRepositoryMock = {
    findByEmail: vi.fn(),
    findById: vi.fn(),
    findByPhone: vi.fn(),
    update: vi.fn(),
    lockById: vi.fn(),
}

const passwordResetRepositoryMock = {
    create: vi.fn(),
    findByTokenHash: vi.fn(),
    invalidatePendingByUserId: vi.fn(),
    markUsed: vi.fn(),
    burn: vi.fn(),
    isPendingById: vi.fn(() => Promise.resolve(true)),
}
const smsAuthChallengeRepositoryMock = {
    create: vi.fn(),
    findById: vi.fn(),
    findLatestPendingForPhoneFlow: vi.fn(),
    // The waiting challenges of a number; a start retires only its session's own.
    findPendingForPhoneFlow: vi.fn(),
    invalidatePendingByIds: vi.fn(),
    lockPhoneFlow: vi.fn(() => Promise.resolve()),
    invalidatePendingForPhoneFlow: vi.fn(),
    consumeAttempt: vi.fn(),
    markInvalidatedIfPending: vi.fn(),
    markConfirmed: vi.fn(),
    markInvalidated: vi.fn(),
    markIssued: vi.fn(),
}

const { inlineQueueRuns, resetInlineQueue } = await import('../../../test-support/inline-queue.js')
const emailServiceMock = {
    send: vi.fn(),
    isConfigured: vi.fn(() => true),
    configurationError: vi.fn((): string | null => null),
}

const destroyAllSessionsMock = vi.fn(() => Promise.resolve({ deleted: 0, complete: true }))
const hashPasswordMock = vi.fn()
// Hoisted: the schema imports nanoid through app/shared/domain/secrets.ts when the mocks load.
const nanoidMock = vi.hoisted(() => vi.fn(() => 'new-session-token'))
const consumeAuthThrottleMock = vi.fn()
const resetAuthThrottleMock = vi.fn()
const issueVerificationCodeMock = vi.fn()
const loggerMock = {
    warn: vi.fn(),
    error: vi.fn(),
}

const originalEnv = { ...process.env }

// A stand-in for the transaction `withTransaction` hands to the repositories; the real
// commit/rollback behaviour is proved against PostgreSQL (one-time-token-race.pg.test.ts).
const TX = vi.hoisted(() => ({ transaction: true }))
// The repositories a claim of an unverified account touches (account-claim-service).
const claimRepositoryMocks = vi.hoisted(() => ({
    emailVerificationRepository: { invalidatePendingByUserId: vi.fn() },
    emailLinkVerificationRepository: { invalidatePendingByUserId: vi.fn() },
    oauthLinkVerificationRepository: { invalidatePendingByUserId: vi.fn() },
    oauthAccountRepository: { deleteByUserId: vi.fn() },
    pushSubscriptionRepository: { deleteByUserId: vi.fn() },
}))
// What the reset says about the sign-in methods still linked (own spec).
const announcePasswordResetMock = vi.hoisted(() => vi.fn(() => Promise.resolve(['github'])))
// The audit write of each write point is covered by its *.pg.test.ts.
vi.mock('#app/shared/audit/audit-service.js', () => ({
    auditService: {
        stamp: vi.fn(() => Promise.resolve({ occurredAt: '2026-11-20 00:00:00' })),
        record: vi.fn(() => Promise.resolve([])),
        logCommitted: vi.fn(),
    },
}))
// The notification center is not reached: its delivery runs in the background against the
// database and would outlive the test (notification-service.spec.ts covers it).
const securityNotice = vi.hoisted(() => vi.fn())
vi.mock('#app/features/notifications/user-notification-service.js', () => ({
    userNotificationService: { security: securityNotice, supportReply: vi.fn() },
}))
vi.mock('#app/features/auth/password-reset-notice-service.js', () => ({
    announcePasswordReset: announcePasswordResetMock,
}))
vi.mock('#app/ports/index.js', async () =>
    (await import('../../../test-support/fake-module-ports.js')).fakeModulePorts(
        claimRepositoryMocks,
    ),
)
vi.mock('#app/shared/user/user-repository.js', () => ({
    userRepository: userRepositoryMock,
}))
vi.mock('#app/shared/auth/password-reset-repository.js', () => ({
    passwordResetRepository: passwordResetRepositoryMock,
}))
vi.mock('#app/shared/auth/sms-auth-challenge-repository.js', () => ({
    smsAuthChallengeRepository: smsAuthChallengeRepositoryMock,
}))
vi.mock('#app/shared/auth/email-verification-repository.js', () => ({
    emailVerificationRepository: claimRepositoryMocks.emailVerificationRepository,
}))
vi.mock('#app/shared/auth/email-link-verification-repository.js', () => ({
    emailLinkVerificationRepository: claimRepositoryMocks.emailLinkVerificationRepository,
}))
vi.mock('#app/features/oauth/oauth-link-verification-repository.js', () => ({
    oauthLinkVerificationRepository: claimRepositoryMocks.oauthLinkVerificationRepository,
}))
vi.mock('#app/features/oauth/oauth-account-repository.js', () => ({
    oauthAccountRepository: claimRepositoryMocks.oauthAccountRepository,
}))
vi.mock('#database/transaction.js', () => ({
    withTransaction: <T>(work: (tx: unknown) => Promise<T>): Promise<T> => work(TX),
}))

vi.mock('#app/shared/notifications/email-service.js', () => ({
    emailService: emailServiceMock,
}))
// Every mail is enqueued; the inline queue runs its job at once, so the mail reaches the mock.
vi.mock('#app/queue/queue-service.js', async () =>
    (await import('../../../test-support/inline-queue.js')).inlineQueueModule(),
)

vi.mock('#vendor/utils/session/redis-session-storage.js', () => ({
    destroyAllSessions: destroyAllSessionsMock,
}))

vi.mock('#app/shared/auth/auth-throttle-service.js', () => ({
    consumeAuthThrottle: consumeAuthThrottleMock,
    resetAuthThrottle: resetAuthThrottleMock,
}))

vi.mock('#app/shared/auth/sms-verification-provider.js', () => ({
    smsVerificationProvider: {
        issueVerificationCode: issueVerificationCodeMock,
    },
}))

vi.mock('metautil', async (importOriginal) => ({
    // The real duration parser: queue job types are defined when their modules load.
    ...(await importOriginal<object>()),
    hashPassword: hashPasswordMock,
}))

vi.mock('nanoid', () => ({
    nanoid: nanoidMock,
}))

vi.mock('#logger', () => ({
    default: loggerMock,
}))

function restoreEnv(): void {
    for (const key of Object.keys(process.env)) {
        if (!(key in originalEnv)) {
            delete process.env[key]
        }
    }

    Object.assign(process.env, originalEnv)
}

async function loadPasswordResetService() {
    process.env['FRONTEND_URL'] = 'https://app.example.com'
    process.env['APP_URL'] = 'https://app.example.com'
    process.env['APP_KEY'] = 'a'.repeat(32)
    process.env['AUTH_PHONE_ENABLED'] = 'true'
    // SMS flows need a provider; the provider module itself is mocked below.
    process.env['AUTH_SMS_PROVIDER'] = 'fake'
    return import('./password-reset-service.js')
}

// A reset of an account whose address is verified is not a claim.
const VERIFIED_USER = {
    id: 7n,
    email: 'jane@example.com',
    emailVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
}

function hashOtp(code: string): string {
    return createHmac('sha256', 'a'.repeat(32)).update(code).digest('hex')
}

beforeEach(() => {
    // No waiting challenge unless a test says otherwise.
    smsAuthChallengeRepositoryMock.findPendingForPhoneFlow.mockResolvedValue([])
    smsAuthChallengeRepositoryMock.invalidatePendingByIds.mockResolvedValue(0)
    // Every code check spends a try first; by default the try succeeds on the row
    // findById returns.
    smsAuthChallengeRepositoryMock.consumeAttempt.mockImplementation(async (id: string) => {
        const found = (await smsAuthChallengeRepositoryMock.findById(id)) as
            { attemptCount?: number } | undefined
        return found === undefined
            ? undefined
            : { ...found, attemptCount: (found.attemptCount ?? 0) + 1 }
    })
    consumeAuthThrottleMock.mockReset()
    consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
})

afterEach(() => {
    resetInlineQueue()
    vi.resetModules()
    vi.clearAllMocks()
    restoreEnv()
})

describe('passwordResetService', () => {
    it('returns generic success for unknown email: one request job, no lookup in the request', async () => {
        userRepositoryMock.findByEmail.mockResolvedValue(undefined)

        const { passwordResetService } = await loadPasswordResetService()
        const result = await passwordResetService.requestPasswordReset('missing@example.com', {
            ipAddress: '127.0.0.1',
        })

        expect(Result.isOk(result)).toBe(true)
        if (Result.isOk(result)) {
            expect(result.value).toEqual({
                message: 'If an account with that email exists, a reset link will be sent shortly.',
            })
        }
        expect(inlineQueueRuns[0]).toMatchObject({
            name: 'auth.password-reset-request',
            payload: { email: 'missing@example.com' },
            outcome: { outcome: 'done', note: 'no_account' },
        })
    })

    it('enqueues the request with the normalised address for a known email', async () => {
        userRepositoryMock.findByEmail.mockResolvedValue(undefined)

        const { passwordResetService } = await loadPasswordResetService()
        const result = await passwordResetService.requestPasswordReset('User@example.com', {
            ipAddress: '127.0.0.1',
        })

        expect(Result.isOk(result)).toBe(true)
        expect(inlineQueueRuns[0]).toMatchObject({
            name: 'auth.password-reset-request',
            payload: { email: 'user@example.com' },
            options: { dedupeKey: 'user@example.com' },
        })
    })

    it('keeps forgot password generic when the worker cannot load the user', async () => {
        userRepositoryMock.findByEmail.mockRejectedValue(new Error('db down'))

        const { passwordResetService } = await loadPasswordResetService()
        const result = await passwordResetService.requestPasswordReset('User@example.com', {
            ipAddress: '127.0.0.1',
        })

        expect(Result.isOk(result)).toBe(true)
        if (Result.isOk(result)) {
            expect(result.value).toEqual({
                message: 'If an account with that email exists, a reset link will be sent shortly.',
            })
        }
        // A throw of the handler: retried by the queue, invisible to the request.
        expect(inlineQueueRuns[0]?.outcome).toMatchObject({ outcome: 'threw' })
    })

    it('the request job creates a token and its mail goes out', async () => {
        userRepositoryMock.lockById.mockResolvedValue({
            id: 7n,
            name: 'Jane',
            email: 'jane@example.com',
        })
        passwordResetRepositoryMock.invalidatePendingByUserId.mockResolvedValue(1)
        passwordResetRepositoryMock.create.mockImplementation(
            async (data: { userId: UserId; tokenHash: string; expiresAt: Date }) => ({
                id: 11n,
                usedAt: null,
                createdAt: new Date(),
                ...data,
            }),
        )
        emailServiceMock.send.mockResolvedValue(
            Result.ok({
                accepted: ['jane@example.com'],
                messageId: 'message-id',
                rejected: [],
                response: '250 OK',
            }),
        )

        userRepositoryMock.findByEmail.mockResolvedValue({ id: 7n, email: 'jane@example.com' })
        await loadPasswordResetService()
        const { passwordResetRequestJob } = await import('./password-reset-service.js')
        const outcome = await passwordResetRequestJob.handle(
            { email: 'jane@example.com' },
            {
                id: '1',
                attempt: 1,
                maxAttempts: 5,
                signal: new AbortController().signal,
                logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
                completeIn: () => Promise.resolve({ ok: true }),
                extend: () => Promise.resolve(true),
            },
        )

        expect(outcome).toBeUndefined()
        // Issued under the user lock, in one transaction.
        expect(userRepositoryMock.lockById).toHaveBeenCalledWith(7n, TX)
        expect(passwordResetRepositoryMock.invalidatePendingByUserId).toHaveBeenCalledWith(7n, TX)
        expect(passwordResetRepositoryMock.create).toHaveBeenCalledTimes(1)
        expect(passwordResetRepositoryMock.create).toHaveBeenCalledWith(expect.anything(), TX)

        const createArg = passwordResetRepositoryMock.create.mock.calls[0]?.[0]
        expect(createArg.userId).toBe(7n)
        expect(createArg.tokenHash).toMatch(/^[a-f0-9]{64}$/)
        expect(createArg.expiresAt).toBeInstanceOf(Date)

        expect(emailServiceMock.send).toHaveBeenCalledWith(
            expect.objectContaining({
                to: 'jane@example.com',
                subject: 'Reset your password',
            }),
        )
    })

    it('rejects expired reset tokens', async () => {
        passwordResetRepositoryMock.findByTokenHash.mockResolvedValue({
            id: 11n,
            userId: uid(7),
            tokenHash: 'hash',
            targetEmail: 'jane@example.com',
            expiresAt: new Date(Date.now() - 1000),
            usedAt: null,
            createdAt: new Date(),
        })
        passwordResetRepositoryMock.burn.mockResolvedValue(undefined)

        const { passwordResetService } = await loadPasswordResetService()
        const result = await passwordResetService.resetPassword(
            'expired-token',
            'new-password',
            'new-password',
            { ipAddress: '127.0.0.1' },
            testProofHolder('email_link'),
        )

        expect(Result.isError(result)).toBe(true)
        if (Result.isError(result)) {
            expect(result.error).toEqual({
                _tag: 'BadRequest',
                reason: 'expired_token',
                message: 'Password reset link has expired',
            })
        }
        expect(passwordResetRepositoryMock.burn).toHaveBeenCalledWith(11n)
        expect(passwordResetRepositoryMock.markUsed).not.toHaveBeenCalled()
        expect(userRepositoryMock.update).not.toHaveBeenCalled()
    })

    it('rejects already used reset tokens', async () => {
        passwordResetRepositoryMock.findByTokenHash.mockResolvedValue({
            id: 11n,
            userId: uid(7),
            tokenHash: 'hash',
            targetEmail: 'jane@example.com',
            expiresAt: new Date(Date.now() + 60_000),
            usedAt: new Date(),
            createdAt: new Date(),
        })

        const { passwordResetService } = await loadPasswordResetService()
        const result = await passwordResetService.resetPassword(
            'used-token',
            'new-password',
            'new-password',
            { ipAddress: '127.0.0.1' },
            testProofHolder('email_link'),
        )

        expect(Result.isError(result)).toBe(true)
        if (Result.isError(result)) {
            expect(result.error).toEqual({
                _tag: 'BadRequest',
                reason: 'used_token',
                message: 'Password reset link has already been used',
            })
        }
        expect(userRepositoryMock.findById).not.toHaveBeenCalled()
        expect(userRepositoryMock.lockById).not.toHaveBeenCalled()
        expect(passwordResetRepositoryMock.markUsed).not.toHaveBeenCalled()
    })

    it('rejects mismatched passwords', async () => {
        const { passwordResetService } = await loadPasswordResetService()
        const result = await passwordResetService.resetPassword(
            'valid-token',
            'new-password',
            'different-password',
            { ipAddress: '127.0.0.1' },
            testProofHolder('email_link'),
        )

        expect(Result.isError(result)).toBe(true)
        if (Result.isError(result)) {
            expect(result.error).toEqual({
                _tag: 'BadRequest',
                reason: 'passwords_mismatch',
                message: 'Passwords do not match',
            })
        }
        expect(passwordResetRepositoryMock.findByTokenHash).not.toHaveBeenCalled()
    })

    it('updates password, rotates session token, and clears redis sessions', async () => {
        passwordResetRepositoryMock.findByTokenHash.mockResolvedValue({
            id: 11n,
            userId: uid(7),
            tokenHash: 'hash',
            targetEmail: 'jane@example.com',
            expiresAt: new Date(Date.now() + 60_000),
            usedAt: null,
            createdAt: new Date(),
        })
        userRepositoryMock.lockById.mockResolvedValue({
            ...VERIFIED_USER,
            phone: '+14155550123',
            sessionToken: 'old-session-token',
        })
        hashPasswordMock.mockResolvedValue('hashed-password')
        destroyAllSessionsMock.mockResolvedValue({ deleted: 2, complete: true })
        userRepositoryMock.update.mockResolvedValue({
            id: 7n,
            password: 'hashed-password',
            sessionToken: 'new-session-token',
        })
        passwordResetRepositoryMock.markUsed.mockResolvedValue({
            id: 11n,
            userId: uid(7),
            usedAt: new Date(),
        })

        const { passwordResetService } = await loadPasswordResetService()
        const result = await passwordResetService.resetPassword(
            'valid-token',
            'new-password',
            'new-password',
            { ipAddress: '127.0.0.1' },
            testProofHolder('email_link'),
        )

        expect(hashPasswordMock).toHaveBeenCalledWith('new-password')
        expect(destroyAllSessionsMock).toHaveBeenCalledWith('old-session-token')
        expect(smsAuthChallengeRepositoryMock.invalidatePendingForPhoneFlow).toHaveBeenCalledWith(
            '+14155550123',
            'reset_phone',
            TX,
        )
        expect(smsAuthChallengeRepositoryMock.invalidatePendingForPhoneFlow).toHaveBeenCalledWith(
            '+14155550123',
            'link_phone',
            TX,
        )
        expect(userRepositoryMock.update).toHaveBeenCalledWith(
            7n,
            {
                password: 'hashed-password',
                sessionToken: 'new-session-token',
            },
            TX,
        )
        // The previous session token and the phone are read from the locked row.
        expect(userRepositoryMock.lockById).toHaveBeenCalledWith(7n, TX)
        expect(userRepositoryMock.findById).not.toHaveBeenCalled()
        expect(passwordResetRepositoryMock.markUsed).toHaveBeenCalledWith(11n, TX)
        expect(passwordResetRepositoryMock.invalidatePendingByUserId).toHaveBeenCalledWith(7n, TX)
        // Order: lock -> consume -> update -> phone challenges (same transaction) -> retire the
        // other links; the sessions are cleaned up only after the commit.
        const order = (fn: { mock: { invocationCallOrder: number[] } }) =>
            fn.mock.invocationCallOrder[0]!
        expect(order(userRepositoryMock.lockById)).toBeLessThan(
            order(passwordResetRepositoryMock.markUsed),
        )
        expect(order(passwordResetRepositoryMock.markUsed)).toBeLessThan(
            order(userRepositoryMock.update),
        )
        expect(order(userRepositoryMock.update)).toBeLessThan(
            order(passwordResetRepositoryMock.invalidatePendingByUserId),
        )
        expect(order(userRepositoryMock.update)).toBeLessThan(
            order(smsAuthChallengeRepositoryMock.invalidatePendingForPhoneFlow),
        )
        expect(order(smsAuthChallengeRepositoryMock.invalidatePendingForPhoneFlow)).toBeLessThan(
            order(passwordResetRepositoryMock.invalidatePendingByUserId),
        )
        expect(order(passwordResetRepositoryMock.invalidatePendingByUserId)).toBeLessThan(
            order(destroyAllSessionsMock),
        )
        expect(Result.isOk(result)).toBe(true)
        if (Result.isOk(result)) {
            expect(result.value).toEqual({ status: 'success', signInMethods: ['github'] })
            expect(securityNotice).toHaveBeenCalledWith(7n, 'password_reset')
            // The notice gets the account as it is after the reset.
            expect(announcePasswordResetMock).toHaveBeenCalledWith(
                expect.objectContaining({ userId: expect.any(BigInt) as bigint }),
            )
        }
    })

    it('starts a phone-only password reset challenge', async () => {
        consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
        userRepositoryMock.findByPhone.mockResolvedValue({
            id: 8n,
            email: null,
            phone: '+14155550123',
        })
        smsAuthChallengeRepositoryMock.findLatestPendingForPhoneFlow.mockResolvedValue(undefined)
        smsAuthChallengeRepositoryMock.invalidatePendingForPhoneFlow.mockResolvedValue(0)
        smsAuthChallengeRepositoryMock.create.mockResolvedValue({
            id: 'reset-challenge-1',
            flow: 'reset_phone',
            phone: '+14155550123',
            codeHash: PENDING_SMS_CODE_HASH_PLACEHOLDER,
            providerRequestId: null,
            metadata: {
                userId: '8',
                ipAddress: '127.0.0.1',
                provider: 'fake',
                sessionId: 'session-id',
            },
            attemptCount: 0,
            resendAvailableAt: new Date('2099-05-15T10:01:00.000Z'),
            expiresAt: new Date('2099-05-15T10:10:00.000Z'),
            confirmedAt: null,
            invalidatedAt: null,
            createdAt: new Date(),
            updatedAt: new Date(),
        })
        issueVerificationCodeMock.mockResolvedValue({
            code: '123456',
            providerRequestId: 'fake-1',
        })
        smsAuthChallengeRepositoryMock.markIssued.mockResolvedValue({
            id: 'reset-challenge-1',
            flow: 'reset_phone',
            phone: '+14155550123',
            codeHash: 'hashed-code',
            providerRequestId: 'fake-1',
            metadata: {
                userId: '8',
                ipAddress: '127.0.0.1',
                provider: 'fake',
                sessionId: 'session-id',
            },
            attemptCount: 0,
            resendAvailableAt: new Date('2099-05-15T10:01:00.000Z'),
            expiresAt: new Date('2099-05-15T10:10:00.000Z'),
            confirmedAt: null,
            invalidatedAt: null,
            createdAt: new Date(),
            updatedAt: new Date(),
        })

        const { passwordResetService } = await loadPasswordResetService()
        const result = await passwordResetService.startPhonePasswordReset('+1 415 555 0123', 'US', {
            ipAddress: '127.0.0.1',
            sessionId: 'session-id',
        })

        expect(Result.isOk(result)).toBe(true)
        if (Result.isOk(result)) {
            expect(result.value.challengeId).toBe('reset-challenge-1')
        }
        expect(issueVerificationCodeMock).toHaveBeenCalledWith({
            phone: '+14155550123',
            flow: 'reset_phone',
        })
    })

    // feat-204 (L-4): the code is sent after the answer, so a send that fails no longer
    // changes the answer; the challenge it leaves behind is invalidated.
    it('answers the start as usual when the challenge expires before markIssued, and invalidates it', async () => {
        consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
        userRepositoryMock.findByPhone.mockResolvedValue({
            id: 8n,
            email: null,
            phone: '+14155550123',
        })
        smsAuthChallengeRepositoryMock.findLatestPendingForPhoneFlow.mockResolvedValue(undefined)
        smsAuthChallengeRepositoryMock.invalidatePendingForPhoneFlow.mockResolvedValue(0)
        smsAuthChallengeRepositoryMock.create.mockResolvedValue({
            id: 'reset-challenge-1',
            flow: 'reset_phone',
            phone: '+14155550123',
            codeHash: PENDING_SMS_CODE_HASH_PLACEHOLDER,
            providerRequestId: null,
            metadata: { userId: '8', ipAddress: '127.0.0.1', provider: 'fake' },
            attemptCount: 0,
            resendAvailableAt: new Date('2099-05-15T10:01:00.000Z'),
            expiresAt: new Date('2099-05-15T10:10:00.000Z'),
            confirmedAt: null,
            invalidatedAt: null,
            createdAt: new Date(),
            updatedAt: new Date(),
        })
        issueVerificationCodeMock.mockResolvedValue({
            code: '123456',
            providerRequestId: 'fake-1',
        })
        smsAuthChallengeRepositoryMock.markIssued.mockResolvedValue(undefined)
        smsAuthChallengeRepositoryMock.markInvalidated.mockResolvedValue({
            id: 'reset-challenge-1',
        })

        const { passwordResetService } = await loadPasswordResetService()
        const result = await passwordResetService.startPhonePasswordReset('+1 415 555 0123', 'US', {
            ipAddress: '127.0.0.1',
            sessionId: 'session-id',
        })

        expect(Result.isOk(result) && result.value.challengeId).toBe('reset-challenge-1')
        await new Promise((resolve) => setImmediate(resolve))
        expect(smsAuthChallengeRepositoryMock.markInvalidated).toHaveBeenCalledWith(
            'reset-challenge-1',
        )
    })

    // ADR 0002: the rotated sessionToken is the revocation, the Redis cleanup is only
    // memory. A failed cleanup must not stop the reset: the token would stay unused
    // after the password has already changed.
    // A concurrent request claimed the token first (markUsed -> undefined).
    it('does not change the password when another request already claimed the token', async () => {
        passwordResetRepositoryMock.findByTokenHash.mockResolvedValue({
            id: 11n,
            userId: uid(7),
            tokenHash: 'hash',
            targetEmail: 'jane@example.com',
            expiresAt: new Date(Date.now() + 60_000),
            usedAt: null,
            createdAt: new Date(),
        })
        userRepositoryMock.lockById.mockResolvedValue({
            ...VERIFIED_USER,
            phone: '+14155550123',
            sessionToken: 'old-session-token',
        })
        hashPasswordMock.mockResolvedValue('hashed-password')
        passwordResetRepositoryMock.markUsed.mockResolvedValue(undefined)

        const { passwordResetService } = await loadPasswordResetService()
        const result = await passwordResetService.resetPassword(
            'valid-token',
            'new-password',
            'new-password',
            { ipAddress: '127.0.0.1' },
            testProofHolder('email_link'),
        )

        expect(Result.isError(result)).toBe(true)
        if (Result.isError(result)) {
            expect(result.error).toEqual({
                _tag: 'BadRequest',
                reason: 'used_token',
                message: 'Password reset link has already been used',
            })
        }
        expect(userRepositoryMock.update).not.toHaveBeenCalled()
        expect(destroyAllSessionsMock).not.toHaveBeenCalled()
        // The phone challenges are retired only after a reset that committed.
        expect(smsAuthChallengeRepositoryMock.invalidatePendingForPhoneFlow).not.toHaveBeenCalled()
        expect(passwordResetRepositoryMock.invalidatePendingByUserId).not.toHaveBeenCalled()
    })

    // The link was still valid at the first look but expired while the request
    // waited for the user lock; the consuming claim refuses it and says so.
    it('answers expired when the token expired while waiting for the user lock', async () => {
        // Valid for 5 ms from the lookup on, the lock takes 20 ms.
        passwordResetRepositoryMock.findByTokenHash.mockImplementation(() =>
            Promise.resolve({
                id: 11n,
                userId: uid(7),
                tokenHash: 'hash',
                targetEmail: 'jane@example.com',
                expiresAt: new Date(Date.now() + 5),
                usedAt: null,
                createdAt: new Date(),
            }),
        )
        userRepositoryMock.lockById.mockImplementation(
            () =>
                new Promise((resolve) =>
                    setTimeout(() => {
                        resolve({
                            ...VERIFIED_USER,
                            phone: null,
                            sessionToken: 'old-session-token',
                        })
                    }, 20),
                ),
        )
        hashPasswordMock.mockResolvedValue('hashed-password')
        passwordResetRepositoryMock.markUsed.mockResolvedValue(undefined)

        const { passwordResetService } = await loadPasswordResetService()
        const result = await passwordResetService.resetPassword(
            'valid-token',
            'new-password',
            'new-password',
            { ipAddress: '127.0.0.1' },
            testProofHolder('email_link'),
        )

        expect(Result.isError(result) && result.error).toEqual({
            _tag: 'BadRequest',
            reason: 'expired_token',
            message: 'Password reset link has expired',
        })
        expect(userRepositoryMock.update).not.toHaveBeenCalled()
        expect(destroyAllSessionsMock).not.toHaveBeenCalled()
    })

    it('answers not found when the user is gone by the time the lock is taken', async () => {
        passwordResetRepositoryMock.findByTokenHash.mockResolvedValue({
            id: 11n,
            userId: uid(7),
            tokenHash: 'hash',
            targetEmail: 'jane@example.com',
            expiresAt: new Date(Date.now() + 60_000),
            usedAt: null,
            createdAt: new Date(),
        })
        userRepositoryMock.lockById.mockResolvedValue(undefined)
        hashPasswordMock.mockResolvedValue('hashed-password')

        const { passwordResetService } = await loadPasswordResetService()
        const result = await passwordResetService.resetPassword(
            'valid-token',
            'new-password',
            'new-password',
            { ipAddress: '127.0.0.1' },
            testProofHolder('email_link'),
        )

        expect(Result.isError(result) && result.error).toMatchObject({ _tag: 'NotFound' })
        expect(passwordResetRepositoryMock.markUsed).not.toHaveBeenCalled()
        expect(userRepositoryMock.update).not.toHaveBeenCalled()
    })

    it('still marks the token used when the Redis cleanup fails', async () => {
        passwordResetRepositoryMock.findByTokenHash.mockResolvedValue({
            id: 11n,
            userId: uid(7),
            tokenHash: 'hash',
            targetEmail: 'jane@example.com',
            expiresAt: new Date(Date.now() + 60_000),
            usedAt: null,
            createdAt: new Date(),
        })
        userRepositoryMock.lockById.mockResolvedValue({
            ...VERIFIED_USER,
            phone: null,
            sessionToken: 'old-session-token',
        })
        hashPasswordMock.mockResolvedValue('hashed-password')
        destroyAllSessionsMock.mockRejectedValue(new Error('redis down'))
        userRepositoryMock.update.mockResolvedValue({
            id: 7n,
            password: 'hashed-password',
            sessionToken: 'new-session-token',
        })
        passwordResetRepositoryMock.markUsed.mockResolvedValue({
            id: 11n,
            userId: uid(7),
            usedAt: new Date(),
        })

        const { passwordResetService } = await loadPasswordResetService()
        const result = await passwordResetService.resetPassword(
            'valid-token',
            'new-password',
            'new-password',
            { ipAddress: '127.0.0.1' },
            testProofHolder('email_link'),
        )

        expect(Result.isOk(result)).toBe(true)
        expect(userRepositoryMock.update).toHaveBeenCalledWith(
            7n,
            {
                password: 'hashed-password',
                sessionToken: 'new-session-token',
            },
            TX,
        )
        expect(destroyAllSessionsMock).toHaveBeenCalledWith('old-session-token')
        expect(passwordResetRepositoryMock.markUsed).toHaveBeenCalledWith(11n, TX)
        expect(securityNotice).toHaveBeenCalledWith(7n, 'password_reset')
    })

    it('completes phone-only password reset and revokes all sessions', async () => {
        smsAuthChallengeRepositoryMock.findById.mockResolvedValue({
            id: 'reset-challenge-1',
            flow: 'reset_phone',
            phone: '+14155550123',
            codeHash: hashOtp('123456'),
            providerRequestId: 'fake-1',
            metadata: { userId: '8', ipAddress: '127.0.0.1', provider: 'fake' },
            attemptCount: 0,
            resendAvailableAt: new Date('2099-05-15T10:01:00.000Z'),
            expiresAt: new Date(Date.now() + 60_000),
            confirmedAt: null,
            invalidatedAt: null,
            createdAt: new Date(),
            updatedAt: new Date(),
        })
        // Read on the row locked inside the reset transaction.
        userRepositoryMock.lockById.mockResolvedValue({
            id: 8n,
            email: null,
            phone: '+14155550123',
            sessionToken: 'old-session-token',
        })
        hashPasswordMock.mockResolvedValue('hashed-password')
        userRepositoryMock.update.mockResolvedValue({
            id: 8n,
            password: 'hashed-password',
            sessionToken: 'new-session-token',
        })
        destroyAllSessionsMock.mockResolvedValue({ deleted: 3, complete: true })
        smsAuthChallengeRepositoryMock.markConfirmed.mockResolvedValue({
            id: 'reset-challenge-1',
            confirmedAt: new Date(),
        })

        consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })

        const { passwordResetService } = await loadPasswordResetService()
        const result = await passwordResetService.completePhonePasswordReset(
            'reset-challenge-1',
            '123456',
            'new-password',
            'new-password',
            { ipAddress: '127.0.0.1' },
            testProofHolder('sms_code'),
        )

        expect(Result.isOk(result)).toBe(true)
        expect(destroyAllSessionsMock).toHaveBeenCalledWith('old-session-token')
        expect(smsAuthChallengeRepositoryMock.invalidatePendingForPhoneFlow).toHaveBeenCalledWith(
            '+14155550123',
            'reset_phone',
            TX,
        )
        expect(smsAuthChallengeRepositoryMock.invalidatePendingForPhoneFlow).toHaveBeenCalledWith(
            '+14155550123',
            'link_phone',
            TX,
        )
        expect(userRepositoryMock.update).toHaveBeenCalledWith(
            8n,
            { password: 'hashed-password', sessionToken: 'new-session-token' },
            TX,
        )
        expect(userRepositoryMock.lockById).toHaveBeenCalledWith(8n, TX)
        expect(smsAuthChallengeRepositoryMock.markConfirmed).toHaveBeenCalledWith(
            'reset-challenge-1',
            TX,
        )
        expect(passwordResetRepositoryMock.invalidatePendingByUserId).toHaveBeenCalledWith(8n, TX)
        expect(securityNotice).toHaveBeenCalledWith(8n, 'password_reset')
    })

    it('completes the phone reset when the Redis cleanup fails', async () => {
        smsAuthChallengeRepositoryMock.findById.mockResolvedValue({
            id: 'reset-challenge-1',
            flow: 'reset_phone',
            phone: '+14155550123',
            codeHash: hashOtp('123456'),
            providerRequestId: 'fake-1',
            metadata: { userId: '8', ipAddress: '127.0.0.1', provider: 'fake' },
            attemptCount: 0,
            resendAvailableAt: new Date('2099-05-15T10:01:00.000Z'),
            expiresAt: new Date(Date.now() + 60_000),
            confirmedAt: null,
            invalidatedAt: null,
            createdAt: new Date(),
            updatedAt: new Date(),
        })
        // Read on the row locked inside the reset transaction.
        userRepositoryMock.lockById.mockResolvedValue({
            id: 8n,
            email: null,
            phone: '+14155550123',
            sessionToken: 'old-session-token',
        })
        hashPasswordMock.mockResolvedValue('hashed-password')
        userRepositoryMock.update.mockResolvedValue({
            id: 8n,
            password: 'hashed-password',
            sessionToken: 'new-session-token',
        })
        destroyAllSessionsMock.mockRejectedValue(new Error('redis down'))
        smsAuthChallengeRepositoryMock.markConfirmed.mockResolvedValue({
            id: 'reset-challenge-1',
            confirmedAt: new Date(),
        })
        consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })

        const { passwordResetService } = await loadPasswordResetService()
        const result = await passwordResetService.completePhonePasswordReset(
            'reset-challenge-1',
            '123456',
            'new-password',
            'new-password',
            { ipAddress: '127.0.0.1' },
            testProofHolder('sms_code'),
        )

        expect(Result.isOk(result)).toBe(true)
        expect(destroyAllSessionsMock).toHaveBeenCalledWith('old-session-token')
        expect(userRepositoryMock.update).toHaveBeenCalledWith(
            8n,
            { password: 'hashed-password', sessionToken: 'new-session-token' },
            TX,
        )
        expect(userRepositoryMock.lockById).toHaveBeenCalledWith(8n, TX)
        expect(smsAuthChallengeRepositoryMock.markConfirmed).toHaveBeenCalledWith(
            'reset-challenge-1',
            TX,
        )
        expect(passwordResetRepositoryMock.invalidatePendingByUserId).toHaveBeenCalledWith(8n, TX)
    })

    it('rejects phone reset completion if the account linked an email after challenge issuance', async () => {
        smsAuthChallengeRepositoryMock.findById.mockResolvedValue({
            id: 'reset-challenge-1',
            flow: 'reset_phone',
            phone: '+14155550123',
            codeHash: hashOtp('123456'),
            providerRequestId: 'fake-1',
            metadata: { userId: '8', ipAddress: '127.0.0.1', provider: 'fake' },
            attemptCount: 0,
            resendAvailableAt: new Date('2099-05-15T10:01:00.000Z'),
            expiresAt: new Date(Date.now() + 60_000),
            confirmedAt: null,
            invalidatedAt: null,
            createdAt: new Date(),
            updatedAt: new Date(),
        })
        userRepositoryMock.lockById.mockResolvedValue({
            id: 8n,
            email: 'user@example.com',
            phone: '+14155550123',
            sessionToken: 'old-session-token',
        })
        hashPasswordMock.mockResolvedValue('hashed-password')
        userRepositoryMock.update.mockResolvedValue({
            id: 8n,
            password: 'hashed-password',
            sessionToken: 'new-session-token',
        })
        destroyAllSessionsMock.mockResolvedValue({ deleted: 3, complete: true })
        smsAuthChallengeRepositoryMock.markConfirmed.mockResolvedValue({
            id: 'reset-challenge-1',
            confirmedAt: new Date(),
        })

        consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })

        const { passwordResetService } = await loadPasswordResetService()
        const result = await passwordResetService.completePhonePasswordReset(
            'reset-challenge-1',
            '123456',
            'new-password',
            'new-password',
            { ipAddress: '127.0.0.1' },
            testProofHolder('sms_code'),
        )

        expect(Result.isError(result)).toBe(true)
        if (Result.isError(result)) {
            expect(result.error).toEqual({
                _tag: 'BadRequest',
                message: 'Phone reset challenge is invalid',
            })
        }
        expect(userRepositoryMock.update).not.toHaveBeenCalled()
        // Refused on the locked row, before the challenge is confirmed.
        expect(smsAuthChallengeRepositoryMock.markConfirmed).not.toHaveBeenCalled()
        expect(userRepositoryMock.update).not.toHaveBeenCalled()
    })

    it("rejects phone reset completion if the user's phone changed after challenge issuance", async () => {
        smsAuthChallengeRepositoryMock.findById.mockResolvedValue({
            id: 'reset-challenge-1',
            flow: 'reset_phone',
            phone: '+14155550123',
            codeHash: hashOtp('123456'),
            providerRequestId: 'fake-1',
            metadata: { userId: '8', ipAddress: '127.0.0.1', provider: 'fake' },
            attemptCount: 0,
            resendAvailableAt: new Date('2099-05-15T10:01:00.000Z'),
            expiresAt: new Date(Date.now() + 60_000),
            confirmedAt: null,
            invalidatedAt: null,
            createdAt: new Date(),
            updatedAt: new Date(),
        })
        userRepositoryMock.lockById.mockResolvedValue({
            id: 8n,
            email: null,
            phone: '+14155550999',
            sessionToken: 'old-session-token',
        })
        consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })

        const { passwordResetService } = await loadPasswordResetService()
        const result = await passwordResetService.completePhonePasswordReset(
            'reset-challenge-1',
            '123456',
            'new-password',
            'new-password',
            { ipAddress: '127.0.0.1' },
            testProofHolder('sms_code'),
        )

        expect(Result.isError(result)).toBe(true)
        if (Result.isError(result)) {
            expect(result.error).toEqual({
                _tag: 'BadRequest',
                message: 'Phone reset challenge is invalid',
            })
        }
        expect(userRepositoryMock.update).not.toHaveBeenCalled()
        // Refused on the locked row, before the challenge is confirmed.
        expect(smsAuthChallengeRepositoryMock.markConfirmed).not.toHaveBeenCalled()
        expect(userRepositoryMock.update).not.toHaveBeenCalled()
    })

    it('returns invalid verification code when a reset challenge has no user binding', async () => {
        smsAuthChallengeRepositoryMock.findById.mockResolvedValue({
            id: 'reset-challenge-1',
            flow: 'reset_phone',
            phone: '+14155550123',
            codeHash: hashOtp('123456'),
            providerRequestId: 'fake-1',
            metadata: { blind: true, ipAddress: '127.0.0.1', provider: 'fake' },
            attemptCount: 0,
            resendAvailableAt: new Date('2099-05-15T10:01:00.000Z'),
            expiresAt: new Date(Date.now() + 60_000),
            confirmedAt: null,
            invalidatedAt: null,
            createdAt: new Date(),
            updatedAt: new Date(),
        })
        consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })

        const { passwordResetService } = await loadPasswordResetService()
        const result = await passwordResetService.completePhonePasswordReset(
            'reset-challenge-1',
            '123456',
            'new-password',
            'new-password',
            { ipAddress: '127.0.0.1' },
            testProofHolder('sms_code'),
        )

        expect(Result.isError(result)).toBe(true)
        if (Result.isError(result)) {
            expect(result.error).toEqual({
                _tag: 'BadRequest',
                message: 'Invalid verification code',
            })
        }
        expect(userRepositoryMock.findById).not.toHaveBeenCalled()
    })
})

it('returns a generic challenge response for phone reset when the account is not eligible', async () => {
    consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
    userRepositoryMock.findByPhone.mockResolvedValue({
        id: 9n,
        email: 'user@example.com',
        phone: '+14155550123',
    })
    smsAuthChallengeRepositoryMock.findLatestPendingForPhoneFlow.mockResolvedValue(undefined)
    smsAuthChallengeRepositoryMock.invalidatePendingForPhoneFlow.mockResolvedValue(0)
    smsAuthChallengeRepositoryMock.create.mockResolvedValue({
        id: 'blind-reset-1',
        flow: 'reset_phone',
        phone: '+14155550123',
        codeHash: 'blind-hash',
        providerRequestId: null,
        metadata: {
            blind: true,
            ipAddress: '127.0.0.1',
            provider: 'fake',
            sessionId: 'session-id',
        },
        attemptCount: 0,
        resendAvailableAt: new Date('2099-05-15T10:01:00.000Z'),
        expiresAt: new Date('2099-05-15T10:10:00.000Z'),
        confirmedAt: null,
        invalidatedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
    })

    const { passwordResetService } = await loadPasswordResetService()
    const result = await passwordResetService.startPhonePasswordReset('+1 415 555 0123', 'US', {
        ipAddress: '127.0.0.1',
        sessionId: 'session-id',
    })

    expect(Result.isOk(result)).toBe(true)
    if (Result.isOk(result)) {
        expect(result.value).toEqual({
            message:
                'If the phone number can be used for password reset, verification instructions will be sent shortly.',
            challengeId: 'blind-reset-1',
            expiresAt: '2099-05-15T10:10:00.000Z',
            resendAvailableAt: '2099-05-15T10:01:00.000Z',
        })
    }
    expect(issueVerificationCodeMock).not.toHaveBeenCalled()
})

it('enforces resend cooldown for phone reset on the server', async () => {
    consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
    userRepositoryMock.findByPhone.mockResolvedValue({
        id: 8n,
        email: null,
        phone: '+14155550123',
    })
    smsAuthChallengeRepositoryMock.findLatestPendingForPhoneFlow.mockResolvedValue({
        id: 'reset-challenge-pending',
        flow: 'reset_phone',
        phone: '+14155550123',
        codeHash: 'hashed-code',
        providerRequestId: 'fake-reset-1',
        metadata: { userId: '8' },
        attemptCount: 0,
        resendAvailableAt: new Date(Date.now() + 45_000),
        expiresAt: new Date(Date.now() + 10 * 60_000),
        confirmedAt: null,
        invalidatedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
    })

    const { passwordResetService } = await loadPasswordResetService()
    const result = await passwordResetService.startPhonePasswordReset('+1 415 555 0123', 'US', {
        ipAddress: '127.0.0.1',
        sessionId: 'session-id',
    })

    expect(Result.isError(result)).toBe(true)
    if (Result.isError(result)) {
        expect(result.error._tag).toBe('RateLimited')
    }
    expect(smsAuthChallengeRepositoryMock.invalidatePendingForPhoneFlow).not.toHaveBeenCalled()
    expect(issueVerificationCodeMock).not.toHaveBeenCalled()
})

// feat-160 (decision Д5): it used to hand the waiting challenge back and send nothing, so a user
// whose SMS never arrived could not get another one while that challenge was alive.
it('sends a new code to the session that started the reset once the cooldown has passed', async () => {
    consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
    userRepositoryMock.findByPhone.mockResolvedValue({
        id: 8n,
        email: null,
        phone: '+14155550123',
    })
    const existing = {
        id: 'reset-challenge-existing',
        flow: 'reset_phone',
        phone: '+14155550123',
        codeHash: 'hashed-code',
        providerRequestId: 'fake-reset-1',
        metadata: { userId: '8', sessionId: 'session-id' },
        attemptCount: 0,
        resendAvailableAt: new Date(Date.now() - 1_000),
        expiresAt: new Date(Date.now() + 10 * 60_000),
        confirmedAt: null,
        invalidatedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
    }
    smsAuthChallengeRepositoryMock.findLatestPendingForPhoneFlow.mockResolvedValue(existing)
    smsAuthChallengeRepositoryMock.findPendingForPhoneFlow.mockResolvedValue([existing])

    const fresh = {
        id: 'reset-challenge-new',
        flow: 'reset_phone',
        phone: '+14155550123',
        codeHash: 'hashed-code',
        providerRequestId: 'fake-reset-2',
        metadata: { userId: '8', sessionId: 'session-id' },
        attemptCount: 0,
        resendAvailableAt: new Date(Date.now() + 60_000),
        expiresAt: new Date(Date.now() + 10 * 60_000),
        confirmedAt: null,
        invalidatedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
    }
    smsAuthChallengeRepositoryMock.invalidatePendingForPhoneFlow.mockResolvedValue(1)
    smsAuthChallengeRepositoryMock.create.mockResolvedValue(fresh)
    issueVerificationCodeMock.mockResolvedValue({
        code: '123456',
        providerRequestId: 'fake-reset-2',
    })
    smsAuthChallengeRepositoryMock.markIssued.mockResolvedValue(fresh)

    const { passwordResetService } = await loadPasswordResetService()
    const result = await passwordResetService.startPhonePasswordReset('+1 415 555 0123', 'US', {
        ipAddress: '127.0.0.1',
        sessionId: 'session-id',
    })

    expect(Result.isOk(result)).toBe(true)
    if (Result.isOk(result)) {
        expect(result.value.challengeId).toBe('reset-challenge-new')
    }
    // Only the session's own waiting challenge is retired.
    expect(smsAuthChallengeRepositoryMock.invalidatePendingByIds).toHaveBeenCalledWith(
        ['reset-challenge-existing'],
        expect.anything(),
    )
    expect(smsAuthChallengeRepositoryMock.invalidatePendingForPhoneFlow).not.toHaveBeenCalled()
    expect(smsAuthChallengeRepositoryMock.create).toHaveBeenCalledTimes(1)
    expect(issueVerificationCodeMock).toHaveBeenCalledTimes(1)
})

// feat-204 (security review 2026-11-12, L-3): the first to start a phone reset used to hold
// the only challenge of the number. Another session, the owner's included, got the generic
// answer with no challenge, and the codes that reached the phone could not be used.
it('gives a different session a challenge of its own and leaves the waiting one in place', async () => {
    consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
    userRepositoryMock.findByPhone.mockResolvedValue({
        id: 8n,
        email: null,
        phone: '+14155550123',
    })
    const existing = {
        id: 'reset-challenge-existing',
        flow: 'reset_phone',
        phone: '+14155550123',
        codeHash: 'hashed-code',
        providerRequestId: 'fake-reset-1',
        metadata: { userId: '8', sessionId: 'first-session' },
        attemptCount: 0,
        resendAvailableAt: new Date(Date.now() - 1_000),
        expiresAt: new Date(Date.now() + 10 * 60_000),
        confirmedAt: null,
        invalidatedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
    }
    smsAuthChallengeRepositoryMock.findLatestPendingForPhoneFlow.mockResolvedValue(existing)
    smsAuthChallengeRepositoryMock.findPendingForPhoneFlow.mockResolvedValue([existing])
    const fresh = {
        ...existing,
        id: 'reset-challenge-own',
        metadata: { userId: '8', sessionId: 'other-session' },
    }
    smsAuthChallengeRepositoryMock.create.mockResolvedValue(fresh)
    issueVerificationCodeMock.mockResolvedValue({ code: '123456', providerRequestId: 'p-2' })
    smsAuthChallengeRepositoryMock.markIssued.mockResolvedValue(fresh)

    const { passwordResetService } = await loadPasswordResetService()
    const result = await passwordResetService.startPhonePasswordReset('+1 415 555 0123', 'US', {
        ipAddress: '127.0.0.1',
        sessionId: 'other-session',
    })

    expect(Result.isOk(result) && result.value.challengeId).toBe('reset-challenge-own')
    // The challenge that was waiting is neither revealed nor retired.
    expect(smsAuthChallengeRepositoryMock.invalidatePendingByIds).toHaveBeenCalledWith(
        [],
        expect.anything(),
    )
    expect(smsAuthChallengeRepositoryMock.invalidatePendingForPhoneFlow).not.toHaveBeenCalled()
    expect(smsAuthChallengeRepositoryMock.create).toHaveBeenCalledWith(
        expect.objectContaining({
            metadata: expect.objectContaining({ sessionId: 'other-session' }),
        }),
        expect.anything(),
    )
    expect(issueVerificationCodeMock).toHaveBeenCalledTimes(1)
})

it('opens nothing for a third session while two challenges of the number are live', async () => {
    consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
    userRepositoryMock.findByPhone.mockResolvedValue({ id: 8n, email: null, phone: '+14155550123' })
    const live = (id: string, sessionId: string) => ({
        id,
        flow: 'reset_phone',
        phone: '+14155550123',
        metadata: { userId: '8', sessionId },
        resendAvailableAt: new Date(Date.now() - 1_000),
        expiresAt: new Date(Date.now() + 10 * 60_000),
        confirmedAt: null,
        invalidatedAt: null,
    })
    smsAuthChallengeRepositoryMock.findPendingForPhoneFlow.mockResolvedValue([
        live('a', 'session-a'),
        live('b', 'session-b'),
    ])

    const { passwordResetService } = await loadPasswordResetService()
    const result = await passwordResetService.startPhonePasswordReset('+1 415 555 0123', 'US', {
        ipAddress: '127.0.0.1',
        sessionId: 'session-c',
    })

    expect(Result.isOk(result) && result.value).toEqual({
        message:
            'If the phone number can be used for password reset, verification instructions will be sent shortly.',
    })
    expect(smsAuthChallengeRepositoryMock.create).not.toHaveBeenCalled()
    expect(smsAuthChallengeRepositoryMock.invalidatePendingByIds).not.toHaveBeenCalled()
    expect(issueVerificationCodeMock).not.toHaveBeenCalled()
})

describe('auth throttle fail-closed (phone reset)', () => {
    const redisDown = (): void => {
        consumeAuthThrottleMock.mockReset()
        consumeAuthThrottleMock.mockRejectedValue(new Error('redis down'))
    }

    it('rejects phone reset start without issuing a code', async () => {
        redisDown()
        const { passwordResetService } = await loadPasswordResetService()
        // ADR 0004: the Redis failure propagates; nothing downstream runs.
        await expect(
            passwordResetService.startPhonePasswordReset('+1 415 555 0123', 'US', {
                ipAddress: '127.0.0.1',
                sessionId: 'session-id',
            }),
        ).rejects.toThrow()
        expect(consumeAuthThrottleMock).toHaveBeenCalledTimes(1)
        expect(smsAuthChallengeRepositoryMock.create).not.toHaveBeenCalled()
        expect(issueVerificationCodeMock).not.toHaveBeenCalled()
    })

    it('rejects phone reset completion without loading the challenge', async () => {
        redisDown()
        const { passwordResetService } = await loadPasswordResetService()
        // ADR 0004: the Redis failure propagates; nothing downstream runs.
        await expect(
            passwordResetService.completePhonePasswordReset(
                'reset-challenge-1',
                '123456',
                'new-password',
                'new-password',
                { ipAddress: '127.0.0.1' },
                testProofHolder('sms_code'),
            ),
        ).rejects.toThrow()
        expect(consumeAuthThrottleMock).toHaveBeenCalledTimes(1)
        expect(smsAuthChallengeRepositoryMock.findById).not.toHaveBeenCalled()
    })
})

describe('forgot password and reset password throttles', () => {
    const GENERIC = { message: expect.any(String) as unknown }

    it('throttles by IP and email before enqueueing the request', async () => {
        userRepositoryMock.findByEmail.mockResolvedValue(undefined)
        const { passwordResetService } = await loadPasswordResetService()
        const { enqueue } = await import('#app/queue/queue-service.js')
        await passwordResetService.requestPasswordReset('User@Example.com', {
            ipAddress: '10.0.0.1',
        })
        const scopes = consumeAuthThrottleMock.mock.calls.map(
            (call) => (call[0] as { scope: string }).scope,
        )
        expect(scopes).toEqual(['forgot_password_ip', 'forgot_password_email'])
        expect(consumeAuthThrottleMock.mock.calls[1]?.[1]).toBe('user@example.com')
        expect(consumeAuthThrottleMock.mock.invocationCallOrder[1]).toBeLessThan(
            vi.mocked(enqueue).mock.invocationCallOrder[0] ?? 0,
        )
    })

    it('answers the same for a known and an unknown address', async () => {
        const { passwordResetService } = await loadPasswordResetService()
        userRepositoryMock.findByEmail.mockResolvedValue(undefined)
        const unknown = await passwordResetService.requestPasswordReset('a@example.com', {
            ipAddress: '10.0.0.2',
        })
        userRepositoryMock.findByEmail.mockResolvedValue({ id: 1n, email: 'b@example.com' })
        userRepositoryMock.lockById.mockResolvedValue(undefined)
        const known = await passwordResetService.requestPasswordReset('b@example.com', {
            ipAddress: '10.0.0.2',
        })
        expect(known).toEqual(unknown)
        // The same path for both: one request job each, no lookup before the answer.
        expect(inlineQueueRuns.map((run) => run.name)).toEqual([
            'auth.password-reset-request',
            'auth.password-reset-request',
        ])
    })

    it.each([
        [
            'the budget is spent',
            () => consumeAuthThrottleMock.mockResolvedValue({ allowed: false, count: 11 }),
        ],
        ['Redis fails', () => consumeAuthThrottleMock.mockRejectedValue(new Error('redis down'))],
    ])('forgot password: nothing enqueued when %s, same generic answer', async (_n, arrange) => {
        arrange()
        const { passwordResetService } = await loadPasswordResetService()
        const result = await passwordResetService.requestPasswordReset('user@example.com', {
            ipAddress: '10.0.0.3',
        })
        expect(Result.isOk(result) && result.value).toEqual(GENERIC)
        expect(userRepositoryMock.findByEmail).not.toHaveBeenCalled()
        expect(inlineQueueRuns).toEqual([])
        expect(emailServiceMock.send).not.toHaveBeenCalled()
    })

    it.each([
        [
            'the budget is spent',
            () => consumeAuthThrottleMock.mockResolvedValue({ allowed: false, count: 21 }),
        ],
        ['Redis fails', () => consumeAuthThrottleMock.mockRejectedValue(new Error('redis down'))],
    ])('reset password: rejected without checking the token when %s', async (_n, arrange) => {
        arrange()
        const { passwordResetService } = await loadPasswordResetService()
        // A spent budget answers Result.err; a Redis failure rejects (ADR 0004). Both refuse.
        const refused = await passwordResetService
            .resetPassword(
                'some-token',
                'new-password',
                'new-password',
                { ipAddress: '10.0.0.4' },
                testProofHolder('email_link'),
            )
            .then(
                (result) => Result.isError(result),
                () => true,
            )
        expect(refused).toBe(true)
        expect(passwordResetRepositoryMock.findByTokenHash).not.toHaveBeenCalled()
        expect(consumeAuthThrottleMock).toHaveBeenCalledWith(
            expect.objectContaining({ scope: 'reset_password_ip' }),
            '10.0.0.4',
        )
    })
})
