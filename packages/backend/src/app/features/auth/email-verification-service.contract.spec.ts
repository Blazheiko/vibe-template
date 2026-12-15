import { Result } from 'better-result'
import type { NormalizedEmail } from '#app/shared/domain/email.js'
import type { SessionToken } from '#app/shared/domain/secrets.js'
import { uid } from '../../../test-support/ids.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
    appErrorCode,
    appErrorMessage,
    appErrorStatus,
    type AppError,
} from '#app/shared/errors/errors.js'
import type { emailVerificationService } from './email-verification-service.js'
import { testRequest } from '../../../test-support/audit-actor.js'
import type { UserId } from '#app/shared/domain/ids.js'

// The session-still-stored guard is required; these cases keep the session.
const sessionStillStored = (): Promise<boolean> => Promise.resolve(true)

// feat-069 (G1): emailVerificationService, state -> answer, before it is split (H2-H5). Every
// row names a state of the repositories and what the caller is told or gets back, and the side
// effects that must or must not have happened. The throttle steps are in
// email-verification-service.throttle-contract.spec.ts; the mails are frozen in
// auth-email-templates.snapshot.spec.ts.

const userRepositoryMock = {
    findById: vi.fn(),
    findByEmail: vi.fn(),
    update: vi.fn(),
    lockById: vi.fn(),
}
const verificationRepositoryMock = {
    create: vi.fn(),
    findByTokenHash: vi.fn(),
    invalidatePendingByUserId: vi.fn(),
    markUsed: vi.fn(),
    burn: vi.fn(),
    isPendingById: vi.fn(() => Promise.resolve(true)),
}
const linkRepositoryMock = {
    create: vi.fn(),
    findByTokenHash: vi.fn(),
    invalidatePendingByUserId: vi.fn(),
    markUsed: vi.fn(),
    burn: vi.fn(),
    isPendingById: vi.fn(() => Promise.resolve(true)),
}
const { inlineQueueRuns, resetInlineQueue } = await import('../../../test-support/inline-queue.js')
const emailServiceMock = {
    send: vi.fn(),
    isConfigured: vi.fn(() => true),
    configurationError: vi.fn((): string | null => null),
}
const consumeAuthThrottleMock = vi.fn()
const loggerMock = { warn: vi.fn(), error: vi.fn(), info: vi.fn() }
const TX = vi.hoisted(() => ({ transaction: true }))
const withTransactionMock = vi.fn(<T>(work: (tx: unknown) => Promise<T>): Promise<T> => work(TX))

// The audit write of each write point is covered by its *.pg.test.ts.
vi.mock('#app/shared/audit/audit-service.js', () => ({
    auditService: {
        stamp: vi.fn(() => Promise.resolve({ occurredAt: '2026-11-20 00:00:00' })),
        record: vi.fn(() => Promise.resolve([])),
        logCommitted: vi.fn(),
    },
}))
vi.mock('#app/shared/user/user-repository.js', () => ({
    userRepository: userRepositoryMock,
}))
vi.mock('#app/shared/auth/email-verification-repository.js', () => ({
    emailVerificationRepository: verificationRepositoryMock,
}))
vi.mock('#app/shared/auth/email-link-verification-repository.js', () => ({
    emailLinkVerificationRepository: linkRepositoryMock,
}))
vi.mock('#database/transaction.js', () => ({
    withTransaction: (work: (tx: unknown) => Promise<unknown>) => withTransactionMock(work),
}))
vi.mock('#app/shared/notifications/email-service.js', () => ({ emailService: emailServiceMock }))
// Every mail is enqueued; the inline queue runs its job at once, so the mail reaches the mock.
vi.mock('#app/queue/queue-service.js', async () =>
    (await import('../../../test-support/inline-queue.js')).inlineQueueModule(),
)
vi.mock('#app/shared/auth/auth-throttle-service.js', () => ({
    consumeAuthThrottle: consumeAuthThrottleMock,
}))
vi.mock('#logger', () => ({ default: loggerMock }))

const originalEnv = { ...process.env }
const FUTURE = new Date(Date.now() + 600_000)
const PAST = new Date(Date.now() - 1000)
const IP = { ipAddress: '203.0.113.9' }
/** The session token the request presented, the user's current one unless a row says not. */
const SESSION = 'session-7' as SessionToken

beforeEach(() => {
    process.env['FRONTEND_URL'] = 'https://app.example.com'
    process.env['APP_URL'] = 'https://app.example.com'
    consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
    withTransactionMock.mockImplementation((work) => work(TX))
})

afterEach(() => {
    resetInlineQueue()
    vi.resetModules()
    vi.resetAllMocks()
    for (const key of Object.keys(process.env)) {
        if (!(key in originalEnv)) delete process.env[key]
    }
    Object.assign(process.env, originalEnv)
})

type Service = typeof emailVerificationService

interface Expected {
    status: number
    code: string
    message: string
}
interface Row {
    name: string
    arrange?: () => void
    call: (service: Service) => Promise<unknown>
    error?: Expected
    /** The call rejects: an infrastructure failure propagates (ADR 0004). */
    throws?: true
    ok?: unknown
    after?: () => void
}

const err = (status: number, code: string, message: string): Expected => ({
    status,
    code,
    message,
})
const badRequest = (message: string): Expected => err(400, 'bad_request', message)

const user = (over: Record<string, unknown> = {}) => ({
    id: 7n,
    name: 'Jane',
    email: 'jane@example.com',
    emailVerifiedAt: null,
    sessionToken: SESSION,
    ...over,
})
const record = (over: Record<string, unknown> = {}) => ({
    id: 11n,
    userId: uid(7),
    usedAt: null,
    expiresAt: FUTURE,
    ...over,
})
const linkRecord = (over: Record<string, unknown> = {}) =>
    record({ targetEmail: 'New@Example.com', ...over })

/** The link is opened from the current session of the account it belongs to. */
const OWN_SESSION = { userId: uid(7), presentedSessionToken: SESSION }
const verify =
    (token = 'tok') =>
    (s: Service) =>
        s.verifyEmail(token, IP, OWN_SESSION, testRequest())

/** A verification token (not a link token) that is found, and a user to confirm. */
function arrangeVerify(over: Record<string, unknown> = {}): void {
    verificationRepositoryMock.findByTokenHash.mockResolvedValue(record())
    // The owner check reads the account before the transaction.
    userRepositoryMock.findById.mockResolvedValue(user(over))
    userRepositoryMock.lockById.mockResolvedValue(user(over))
    verificationRepositoryMock.markUsed.mockResolvedValue(record())
    userRepositoryMock.update.mockResolvedValue(user())
}
/** No verification token, but a link token. */
function arrangeLink(): void {
    verificationRepositoryMock.findByTokenHash.mockResolvedValue(undefined)
    linkRepositoryMock.findByTokenHash.mockResolvedValue(linkRecord())
    userRepositoryMock.lockById.mockResolvedValue(user({ email: null }))
    userRepositoryMock.findByEmail.mockResolvedValue(undefined)
    linkRepositoryMock.markUsed.mockResolvedValue(linkRecord())
    userRepositoryMock.update.mockResolvedValue(user())
}

const ROWS: readonly Row[] = [
    // --- sendVerificationEmail --------------------------------------------------------------
    {
        name: 'sendVerificationEmail · unknown user',
        arrange: () => userRepositoryMock.lockById.mockResolvedValue(undefined),
        call: (s) => s.sendVerificationEmail(uid(7)),
        error: err(404, 'not_found', 'User not found'),
    },
    {
        name: 'sendVerificationEmail · already verified: nothing is made, nothing is sent',
        arrange: () =>
            userRepositoryMock.lockById.mockResolvedValue(user({ emailVerifiedAt: new Date() })),
        call: (s) => s.sendVerificationEmail(uid(7)),
        ok: { message: 'Email is already verified' },
        after: () => {
            expect(verificationRepositoryMock.invalidatePendingByUserId).not.toHaveBeenCalled()
            expect(verificationRepositoryMock.create).not.toHaveBeenCalled()
            expect(emailServiceMock.send).not.toHaveBeenCalled()
        },
    },
    {
        name: 'sendVerificationEmail · earlier tokens are invalidated first',
        arrange: () => {
            userRepositoryMock.lockById.mockResolvedValue(user())
            verificationRepositoryMock.invalidatePendingByUserId.mockRejectedValue(new Error('db'))
        },
        call: (s) => s.sendVerificationEmail(uid(7)),
        throws: true,
        after: () => {
            expect(verificationRepositoryMock.create).not.toHaveBeenCalled()
        },
    },
    {
        name: 'sendVerificationEmail · the token cannot be stored',
        arrange: () => {
            userRepositoryMock.lockById.mockResolvedValue(user())
            verificationRepositoryMock.create.mockRejectedValue(new Error('db'))
        },
        call: (s) => s.sendVerificationEmail(uid(7)),
        throws: true,
        after: () => {
            expect(emailServiceMock.send).not.toHaveBeenCalled()
        },
    },
    {
        name: 'sendVerificationEmail · an account without an e-mail: refused on the locked row, no token',
        arrange: () => {
            userRepositoryMock.lockById.mockResolvedValue(user({ email: null }))
            verificationRepositoryMock.create.mockResolvedValue({ id: 1n })
        },
        call: (s) => s.sendVerificationEmail(uid(7)),
        error: badRequest('Email verification requires an email address'),
        after: () => {
            expect(verificationRepositoryMock.invalidatePendingByUserId).not.toHaveBeenCalled()
            expect(verificationRepositoryMock.create).not.toHaveBeenCalled()
            expect(emailServiceMock.send).not.toHaveBeenCalled()
        },
    },
    {
        name: 'sendVerificationEmail · the transport fails: the answer stands, the queue retries',
        arrange: () => {
            userRepositoryMock.lockById.mockResolvedValue(user())
            verificationRepositoryMock.create.mockResolvedValue({ id: 1n })
            emailServiceMock.send.mockRejectedValue(new Error('smtp'))
        },
        call: (s) => s.sendVerificationEmail(uid(7)),
        ok: { message: 'Verification email will be sent shortly' },
        after: () => {
            expect(inlineQueueRuns.map((run) => run.name)).toEqual(['email.verify-registration'])
            expect(inlineQueueRuns[0]!.options).toEqual({ tx: TX })
            const outcome = inlineQueueRuns[0]!.outcome as { outcome: string; error: unknown }
            expect(outcome.outcome).toBe('threw')
            expect((outcome.error as { code: string }).code).toBe('transport_error')
        },
    },
    {
        name: 'sendVerificationEmail · mail not configured: the configuration error, nothing locked',
        arrange: () => {
            emailServiceMock.configurationError.mockReturnValue('Email service is disabled')
        },
        call: (s) => s.sendVerificationEmail(uid(7)),
        error: err(500, 'internal_error', 'Email service is disabled'),
        after: () => {
            expect(userRepositoryMock.lockById).not.toHaveBeenCalled()
            expect(verificationRepositoryMock.create).not.toHaveBeenCalled()
            expect(inlineQueueRuns).toEqual([])
        },
    },
    {
        name: 'sendVerificationEmail · sent: only the hash of the token is stored, for 24 hours',
        arrange: () => {
            userRepositoryMock.lockById.mockResolvedValue(user())
            verificationRepositoryMock.create.mockResolvedValue({ id: 1n })
            emailServiceMock.send.mockResolvedValue(Result.ok(undefined))
        },
        call: (s) => s.sendVerificationEmail(uid(7)),
        ok: { message: 'Verification email will be sent shortly' },
        after: () => {
            const created = verificationRepositoryMock.create.mock.calls[0]![0] as {
                userId: UserId
                tokenHash: string
                expiresAt: Date
            }
            const mail = emailServiceMock.send.mock.calls[0]![0] as { to: string; text: string }
            const raw = /token=([\w-]+)/.exec(mail.text)![1]!
            expect(mail.to).toBe('jane@example.com')
            expect(mail.text).toContain(`https://app.example.com/verify-email?token=${raw}`)
            expect(created.userId).toBe(7n)
            expect(created.tokenHash).toMatch(/^[0-9a-f]{64}$/)
            expect(created.tokenHash).not.toContain(raw)
            expect(created.expiresAt.getTime() - Date.now()).toBeGreaterThan(23 * 3_600_000)
            expect(created.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(24 * 3_600_000)
            // Lock, retire and store in one transaction, in that order.
            expect(withTransactionMock).toHaveBeenCalledTimes(1)
            expect(userRepositoryMock.lockById).toHaveBeenCalledWith(7n, TX)
            expect(verificationRepositoryMock.invalidatePendingByUserId).toHaveBeenCalledWith(
                7n,
                TX,
            )
            expect(verificationRepositoryMock.create).toHaveBeenCalledWith(expect.anything(), TX)
            expect(userRepositoryMock.lockById.mock.invocationCallOrder[0]).toBeLessThan(
                verificationRepositoryMock.invalidatePendingByUserId.mock.invocationCallOrder[0]!,
            )
            expect(
                verificationRepositoryMock.invalidatePendingByUserId.mock.invocationCallOrder[0],
            ).toBeLessThan(verificationRepositoryMock.create.mock.invocationCallOrder[0]!)
        },
    },
    // --- sendLinkVerificationEmail ----------------------------------------------------------
    {
        name: 'sendLinkVerificationEmail · unknown user',
        arrange: () => userRepositoryMock.lockById.mockResolvedValue(undefined),
        call: (s) =>
            s.sendLinkVerificationEmail(uid(7), 'new@example.com' as NormalizedEmail, SESSION),
        error: err(404, 'not_found', 'User not found'),
    },
    {
        name: 'sendLinkVerificationEmail · the session was rotated after the request was let in',
        arrange: () =>
            userRepositoryMock.lockById.mockResolvedValue(
                user({ email: null, sessionToken: 'session-rotated' }),
            ),
        call: (s) =>
            s.sendLinkVerificationEmail(uid(7), 'new@example.com' as NormalizedEmail, SESSION),
        error: err(401, 'unauthorized', 'Session has been revoked'),
        after: () => {
            expect(linkRepositoryMock.invalidatePendingByUserId).not.toHaveBeenCalled()
            expect(linkRepositoryMock.create).not.toHaveBeenCalled()
            expect(emailServiceMock.send).not.toHaveBeenCalled()
        },
    },
    {
        name: 'sendLinkVerificationEmail · no presented session token',
        arrange: () => userRepositoryMock.lockById.mockResolvedValue(user({ email: null })),
        call: (s) =>
            s.sendLinkVerificationEmail(uid(7), 'new@example.com' as NormalizedEmail, undefined),
        error: err(401, 'unauthorized', 'Session has been revoked'),
        after: () => {
            expect(linkRepositoryMock.create).not.toHaveBeenCalled()
            expect(emailServiceMock.send).not.toHaveBeenCalled()
        },
    },
    {
        name: 'sendLinkVerificationEmail · the locked account already has an address',
        arrange: () => userRepositoryMock.lockById.mockResolvedValue(user()),
        call: (s) =>
            s.sendLinkVerificationEmail(uid(7), 'new@example.com' as NormalizedEmail, SESSION),
        error: badRequest('Email is already linked to this account'),
        after: () => {
            expect(linkRepositoryMock.invalidatePendingByUserId).not.toHaveBeenCalled()
            expect(linkRepositoryMock.create).not.toHaveBeenCalled()
            expect(emailServiceMock.send).not.toHaveBeenCalled()
        },
    },
    {
        name: 'sendLinkVerificationEmail · earlier link tokens are invalidated first',
        arrange: () => {
            userRepositoryMock.lockById.mockResolvedValue(user({ email: null }))
            linkRepositoryMock.invalidatePendingByUserId.mockRejectedValue(new Error('db'))
        },
        call: (s) =>
            s.sendLinkVerificationEmail(uid(7), 'new@example.com' as NormalizedEmail, SESSION),
        throws: true,
        after: () => {
            expect(linkRepositoryMock.create).not.toHaveBeenCalled()
        },
    },
    {
        name: 'sendLinkVerificationEmail · the token cannot be stored',
        arrange: () => {
            userRepositoryMock.lockById.mockResolvedValue(user({ email: null }))
            linkRepositoryMock.create.mockRejectedValue(new Error('db'))
        },
        call: (s) =>
            s.sendLinkVerificationEmail(uid(7), 'new@example.com' as NormalizedEmail, SESSION),
        throws: true,
    },
    {
        name: 'sendLinkVerificationEmail · the transport fails: success, the queue retries the mail',
        arrange: () => {
            userRepositoryMock.lockById.mockResolvedValue(user({ email: null }))
            linkRepositoryMock.create.mockResolvedValue({ id: 1n })
            emailServiceMock.send.mockRejectedValue(new Error('smtp'))
        },
        call: (s) =>
            s.sendLinkVerificationEmail(uid(7), 'new@example.com' as NormalizedEmail, SESSION),
        ok: { message: 'Verification email will be sent shortly' },
        after: () => {
            expect(inlineQueueRuns.map((run) => run.name)).toEqual(['email.verify-link'])
            expect(inlineQueueRuns[0]!.options).toEqual({ tx: TX })
        },
    },
    {
        name: 'sendLinkVerificationEmail · the mail goes to the NEW address, the token remembers it',
        arrange: () => {
            userRepositoryMock.lockById.mockResolvedValue(user({ email: null }))
            linkRepositoryMock.create.mockResolvedValue({ id: 1n })
            emailServiceMock.send.mockResolvedValue(Result.ok(undefined))
        },
        call: (s) =>
            s.sendLinkVerificationEmail(uid(7), 'new@example.com' as NormalizedEmail, SESSION),
        ok: { message: 'Verification email will be sent shortly' },
        after: () => {
            expect(linkRepositoryMock.create).toHaveBeenCalledWith(
                expect.objectContaining({ userId: uid(7), targetEmail: 'new@example.com' }),
                TX,
            )
            expect(userRepositoryMock.lockById).toHaveBeenCalledWith(7n, TX)
            expect(linkRepositoryMock.invalidatePendingByUserId).toHaveBeenCalledWith(7n, TX)
            expect(emailServiceMock.send).toHaveBeenCalledWith(
                expect.objectContaining({ to: 'new@example.com' }),
            )
        },
    },
    // --- verifyEmail: the registration token ------------------------------------------------
    {
        name: 'verifyEmail · blank token, after the counter is spent',
        call: verify('   '),
        error: badRequest('Verification token is required'),
        after: () => {
            expect(consumeAuthThrottleMock).toHaveBeenCalledTimes(1)
        },
    },
    {
        name: 'verifyEmail · a token nobody knows',
        arrange: () => {
            verificationRepositoryMock.findByTokenHash.mockResolvedValue(undefined)
            linkRepositoryMock.findByTokenHash.mockResolvedValue(undefined)
        },
        call: verify(),
        error: badRequest('Verification link is invalid'),
    },
    {
        name: 'verifyEmail · the token has been used',
        arrange: () =>
            verificationRepositoryMock.findByTokenHash.mockResolvedValue(
                record({ usedAt: new Date() }),
            ),
        call: verify(),
        error: badRequest('Verification link has already been used'),
    },
    {
        name: 'verifyEmail · the token has expired and is burnt',
        arrange: () =>
            verificationRepositoryMock.findByTokenHash.mockResolvedValue(
                record({ expiresAt: PAST }),
            ),
        call: verify(),
        error: badRequest('Verification link has expired'),
        after: () => {
            expect(verificationRepositoryMock.burn).toHaveBeenCalledWith(11n)
            expect(verificationRepositoryMock.markUsed).not.toHaveBeenCalled()
            expect(userRepositoryMock.update).not.toHaveBeenCalled()
        },
    },
    {
        name: 'verifyEmail · the user is gone',
        arrange: () => {
            verificationRepositoryMock.findByTokenHash.mockResolvedValue(record())
            userRepositoryMock.findById.mockResolvedValue(undefined)
        },
        call: verify(),
        error: err(404, 'not_found', 'User not found'),
        after: () => {
            expect(userRepositoryMock.lockById).not.toHaveBeenCalled()
            expect(verificationRepositoryMock.markUsed).not.toHaveBeenCalled()
            expect(userRepositoryMock.update).not.toHaveBeenCalled()
        },
    },
    {
        name: 'verifyEmail · the user is gone by the time the lock is taken',
        arrange: () => {
            arrangeVerify()
            userRepositoryMock.lockById.mockResolvedValue(undefined)
        },
        call: verify(),
        error: err(404, 'not_found', 'User not found'),
        after: () => {
            expect(verificationRepositoryMock.markUsed).not.toHaveBeenCalled()
            expect(userRepositoryMock.update).not.toHaveBeenCalled()
        },
    },
    {
        name: 'verifyEmail · the claim is lost to a concurrent request',
        arrange: () => {
            arrangeVerify()
            verificationRepositoryMock.markUsed.mockResolvedValue(undefined)
        },
        call: verify(),
        error: badRequest('Verification link has already been used'),
        after: () => {
            expect(userRepositoryMock.update).not.toHaveBeenCalled()
            expect(verificationRepositoryMock.invalidatePendingByUserId).not.toHaveBeenCalled()
        },
    },
    {
        name: 'verifyEmail · the token expired while waiting for the user lock',
        arrange: () => {
            arrangeVerify()
            // Still valid at the first look, gone by the consuming claim.
            verificationRepositoryMock.findByTokenHash.mockImplementation(() =>
                Promise.resolve(record({ expiresAt: new Date(Date.now() + 5) })),
            )
            verificationRepositoryMock.markUsed.mockImplementation(
                () =>
                    new Promise((resolve) =>
                        setTimeout(() => {
                            resolve(undefined)
                        }, 20),
                    ),
            )
        },
        call: verify(),
        error: badRequest('Verification link has expired'),
        after: () => {
            expect(userRepositoryMock.update).not.toHaveBeenCalled()
        },
    },
    {
        name: 'verifyEmail · a failure inside the transaction fails the request',
        arrange: () => {
            arrangeVerify()
            userRepositoryMock.update.mockResolvedValue(undefined)
        },
        call: verify(),
        throws: true,
    },
    {
        name: 'verifyEmail · ok claims the token and confirms the address in one transaction',
        arrange: () => {
            arrangeVerify()
        },
        call: verify(' tok '),
        ok: { message: 'Email confirmed successfully' },
        after: () => {
            expect(withTransactionMock).toHaveBeenCalledTimes(1)
            expect(userRepositoryMock.lockById).toHaveBeenCalledWith(7n, TX)
            expect(verificationRepositoryMock.markUsed).toHaveBeenCalledWith(11n, TX)
            expect(userRepositoryMock.update).toHaveBeenCalledWith(
                7n,
                { emailVerifiedAt: expect.any(Date) },
                TX,
            )
            expect(verificationRepositoryMock.invalidatePendingByUserId).toHaveBeenCalledWith(
                7n,
                TX,
            )
            expect(userRepositoryMock.lockById.mock.invocationCallOrder[0]).toBeLessThan(
                verificationRepositoryMock.markUsed.mock.invocationCallOrder[0]!,
            )
        },
    },
    {
        name: 'verifyEmail · an already verified account only has its token burnt',
        arrange: () => {
            arrangeVerify({ emailVerifiedAt: new Date() })
        },
        call: verify(),
        ok: { message: 'Email confirmed successfully' },
        after: () => {
            expect(verificationRepositoryMock.markUsed).toHaveBeenCalledWith(11n, TX)
            expect(userRepositoryMock.update).not.toHaveBeenCalled()
        },
    },
    // --- verifyEmail: the link token --------------------------------------------------------
    {
        name: 'verifyEmail · a link token that has been used',
        arrange: () => {
            arrangeLink()
            linkRepositoryMock.findByTokenHash.mockResolvedValue(linkRecord({ usedAt: new Date() }))
        },
        call: verify(),
        error: badRequest('Verification link has already been used'),
    },
    {
        name: 'verifyEmail · a link token that has expired is burnt',
        arrange: () => {
            arrangeLink()
            linkRepositoryMock.findByTokenHash.mockResolvedValue(linkRecord({ expiresAt: PAST }))
        },
        call: verify(),
        error: badRequest('Verification link has expired'),
        after: () => {
            expect(linkRepositoryMock.burn).toHaveBeenCalledWith(11n)
            expect(linkRepositoryMock.markUsed).not.toHaveBeenCalled()
        },
    },
    {
        name: 'verifyEmail · the link token user is gone',
        arrange: () => {
            arrangeLink()
            userRepositoryMock.lockById.mockResolvedValue(undefined)
        },
        call: verify(),
        error: err(404, 'not_found', 'User not found'),
        after: () => {
            expect(linkRepositoryMock.markUsed).not.toHaveBeenCalled()
            expect(userRepositoryMock.update).not.toHaveBeenCalled()
        },
    },
    {
        name: 'verifyEmail · the locked account got an address meanwhile: link spent, not applied',
        arrange: () => {
            arrangeLink()
            userRepositoryMock.lockById.mockResolvedValue(user({ email: 'other@example.com' }))
        },
        call: verify(),
        error: err(409, 'conflict', 'Email is already linked to this account'),
        after: () => {
            expect(linkRepositoryMock.markUsed).toHaveBeenCalledWith(11n, TX)
            expect(userRepositoryMock.update).not.toHaveBeenCalled()
            expect(linkRepositoryMock.invalidatePendingByUserId).not.toHaveBeenCalled()
        },
    },
    {
        name: 'verifyEmail · the address got taken by another account meanwhile',
        arrange: () => {
            arrangeLink()
            userRepositoryMock.findByEmail.mockResolvedValue(user({ id: 99n }))
        },
        call: verify(),
        error: err(409, 'conflict', 'Email is already linked to another account'),
        after: () => {
            expect(linkRepositoryMock.markUsed).not.toHaveBeenCalled()
        },
    },
    {
        name: 'verifyEmail · the unique index decides the race: 409, not 500',
        arrange: () => {
            arrangeLink()
            userRepositoryMock.update.mockRejectedValue(
                Object.assign(new Error('duplicate key'), { code: '23505' }),
            )
        },
        call: verify(),
        error: err(409, 'conflict', 'Email is already linked to another account'),
    },
    {
        name: 'verifyEmail · any other failure of the link transaction stays a 500',
        arrange: () => {
            arrangeLink()
            userRepositoryMock.update.mockRejectedValue(new Error('db'))
        },
        call: verify(),
        throws: true,
    },
    {
        name: 'verifyEmail · the claim of a link token is lost to a concurrent request',
        arrange: () => {
            arrangeLink()
            linkRepositoryMock.markUsed.mockResolvedValue(undefined)
        },
        call: verify(),
        error: badRequest('Verification link has already been used'),
        after: () => {
            expect(userRepositoryMock.update).not.toHaveBeenCalled()
        },
    },
    {
        name: 'verifyEmail · a link token links the lower-cased address, verified, in one transaction',
        arrange: () => {
            arrangeLink()
        },
        call: verify(),
        ok: { message: 'Email linked successfully' },
        after: () => {
            expect(userRepositoryMock.findByEmail).toHaveBeenCalledWith('new@example.com')
            expect(userRepositoryMock.lockById).toHaveBeenCalledWith(7n, TX)
            expect(linkRepositoryMock.markUsed).toHaveBeenCalledWith(11n, TX)
            expect(userRepositoryMock.update).toHaveBeenCalledWith(
                7n,
                { email: 'new@example.com', emailVerifiedAt: expect.any(Date) },
                TX,
            )
            expect(linkRepositoryMock.invalidatePendingByUserId).toHaveBeenCalledWith(7n, TX)
        },
    },
    // --- queueVerificationEmail -------------------------------------------------------------
    {
        name: 'queueVerificationEmail · unknown user',
        arrange: () => userRepositoryMock.findById.mockResolvedValue(undefined),
        call: (s) => s.queueVerificationEmail(uid(7), sessionStillStored),
        error: err(404, 'not_found', 'User not found'),
    },
    {
        name: 'queueVerificationEmail · already verified',
        arrange: () =>
            userRepositoryMock.findById.mockResolvedValue(user({ emailVerifiedAt: new Date() })),
        call: (s) => s.queueVerificationEmail(uid(7), sessionStillStored),
        ok: { message: 'Email is already verified' },
        after: () => {
            expect(emailServiceMock.send).not.toHaveBeenCalled()
        },
    },
    {
        name: 'queueVerificationEmail · answers at once, the mail goes out in the background',
        arrange: () => {
            userRepositoryMock.findById.mockResolvedValue(user())
            // The background sender issues the token under the user lock.
            userRepositoryMock.lockById.mockResolvedValue(user())
            verificationRepositoryMock.create.mockResolvedValue({ id: 1n })
            emailServiceMock.send.mockResolvedValue(Result.ok(undefined))
        },
        call: (s) => s.queueVerificationEmail(uid(7), sessionStillStored),
        ok: { message: 'Verification email will be sent shortly' },
        after: () => {
            expect(emailServiceMock.send).toHaveBeenCalledTimes(1)
        },
    },
    {
        // A logout in another tab deleted the session record after the request was let in.
        name: 'queueVerificationEmail · session record gone: 401, no mail',
        arrange: () => {
            userRepositoryMock.findById.mockResolvedValue(user())
            userRepositoryMock.lockById.mockResolvedValue(user())
            verificationRepositoryMock.create.mockResolvedValue({ id: 1n })
            emailServiceMock.send.mockResolvedValue(Result.ok(undefined))
        },
        call: (s) => s.queueVerificationEmail(uid(7), () => Promise.resolve(false)),
        error: err(401, 'unauthorized', 'Session has been revoked'),
        after: () => {
            expect(emailServiceMock.send).not.toHaveBeenCalled()
            expect(verificationRepositoryMock.create).not.toHaveBeenCalled()
        },
    },
]

function describeError(error: AppError): Expected {
    return {
        status: appErrorStatus(error),
        code: appErrorCode(error),
        message: appErrorMessage(error),
    }
}

async function load(): Promise<Service> {
    return (await import('./email-verification-service.js')).emailVerificationService
}

describe.each(ROWS)('emailVerificationService · $name', (row) => {
    it('answers as the table says and leaves the stated side effects', async () => {
        row.arrange?.()
        // ADR 0004: an infrastructure failure is not an AppError; it propagates to the transport.
        if (row.throws === true) {
            await expect(row.call(await load())).rejects.toBeInstanceOf(Error)
        } else {
            const result = (await row.call(await load())) as Result<unknown, AppError>

            if (row.error === undefined) {
                expect(
                    Result.isOk(result),
                    JSON.stringify(Result.isError(result) && result.error),
                ).toBe(true)
                if (Result.isOk(result) && row.ok !== undefined)
                    expect(result.value).toEqual(row.ok)
            } else {
                expect(Result.isError(result)).toBe(true)
                if (Result.isError(result)) expect(describeError(result.error)).toEqual(row.error)
            }
        }
        // queueVerificationEmail sends from a detached promise: let it settle.
        await new Promise((resolve) => setImmediate(resolve))
        row.after?.()
    })
})

describe('emailVerificationService · the background senders', () => {
    it('log a failed send as a warning with the reason and the trigger, and do not throw', async () => {
        userRepositoryMock.lockById.mockResolvedValue(undefined)
        const service = await load()
        await expect(
            service.sendVerificationEmailInBackground(uid(7), 'manual resend'),
        ).resolves.toBeUndefined()
        expect(loggerMock.warn).toHaveBeenCalledWith(
            { userId: '7', reason: 'User not found', trigger: 'manual resend' },
            'Verification email not enqueued',
        )
    })

    it('log an unexpected throw as an error and do not throw', async () => {
        const boom = new Error('boom')
        const service = await load()
        vi.spyOn(service, 'sendVerificationEmail').mockRejectedValue(boom)
        await expect(
            service.sendVerificationEmailInBackground(uid(7), 'unverified login'),
        ).resolves.toBeUndefined()
        expect(loggerMock.error).toHaveBeenCalledWith(
            { err: boom, userId: '7', trigger: 'unverified login' },
            'Unexpected error while enqueueing the verification email',
        )
    })

    it('after registration tell the log why the mail was sent', async () => {
        userRepositoryMock.lockById.mockResolvedValue(undefined)
        const service = await load()
        await service.sendVerificationEmailAfterRegistration(uid(7))
        expect(loggerMock.warn).toHaveBeenCalledWith(
            expect.objectContaining({ trigger: 'registration' }),
            'Verification email not enqueued',
        )
    })
})
