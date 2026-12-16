import { Result } from 'better-result'
import type { SessionToken } from '#app/shared/domain/secrets.js'
import { uid } from '../../../test-support/ids.js'
import { throttlePolicies } from '#config/throttle-policies.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SessionAuthState } from 'shared/mfa'
import { testUserActor } from '../../../test-support/audit-actor.js'

// The session-still-stored guard is required; these cases keep the session.
const sessionStillStored = (): Promise<boolean> => Promise.resolve(true)

const ORIGINAL_ENV = { ...process.env }

const userRepositoryMock = {
    findByEmail: vi.fn(),
    findById: vi.fn(),
    emailExistsForOtherUser: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    updateIfSessionToken: vi.fn(),
    findSessionToken: vi.fn(),
    changePasswordIfCurrent: vi.fn(),
}

// The user token the request's session cookie presented (Auth.getPresentedUserToken).
const PRESENTED_TOKEN = 'presented-session-token' as SessionToken
const SESSION_REVOKED_ERROR = {
    _tag: 'Unauthorized',
    message: 'Session has been revoked',
    reason: 'session_revoked',
}

// The session proved the password through POST /auth/reauth just now.
const FRESH_PASSWORD: SessionAuthState = {
    v: 1,
    amr: ['pwd'],
    aal: 1,
    authenticatedAt: new Date().toISOString(),
    verified: { pwd: new Date().toISOString() },
}

const authMock = {
    login: vi.fn(),
    logout: vi.fn(),
    logoutAll: vi.fn(() => Promise.resolve({ deleted: 0, complete: true })),
    getUserId: vi.fn(() => '7'),
    getPresentedUserToken: vi.fn((): string | undefined => PRESENTED_TOKEN),
}

const securityNotice = vi.fn()
// The audit write of each write point is covered by its *.pg.test.ts.
// These accounts have no second factor; the second step has its own tests.
vi.mock('#app/features/mfa/index.js', async () => {
    const { Result: R } = await import('better-result')
    return { startSecondStepIfRequired: () => Promise.resolve(R.ok(null)) }
})
vi.mock('#app/shared/audit/audit-service.js', () => ({
    auditService: {
        stamp: vi.fn(() => Promise.resolve({ occurredAt: '2026-11-20 00:00:00' })),
        record: vi.fn(() => Promise.resolve([])),
        logCommitted: vi.fn(),
    },
}))
vi.mock('#app/features/notifications/user-notification-service.js', () => ({
    userNotificationService: { security: securityNotice, supportReply: vi.fn() },
}))
const notifyNewSignIn = vi.fn()
vi.mock('#app/shared/auth/new-sign-in-notice.js', () => ({ notifyNewSignIn }))

const sessionMock = {
    sessionInfo: {
        id: 'session-id',
        data: {},
    },
    destroySession: vi.fn(),
}

const loggerMock = {
    warn: vi.fn(),
    info: vi.fn(),
}

const hashPasswordMock = vi.fn()
const validatePasswordMock = vi.fn()
const generateWsTokenMock = vi.fn()
const consumeAuthThrottleMock = vi.fn()
const resetAuthThrottleMock = vi.fn()
const sendVerificationEmailAfterRegistrationMock = vi.fn()
const sendLinkVerificationEmailMock = vi.fn()
const sendVerificationEmailInBackgroundMock = vi.fn()
const destroyAllSessionsMock = vi.fn(() => Promise.resolve({ deleted: 0, complete: true }))
const ROTATED_LOGOUT_CSRF_TOKEN = 'b'.repeat(43)
const ROTATED_LOGOUT_ALL_CSRF_TOKEN = 'c'.repeat(43)
const ANONYMOUS_AFTER_LOGOUT_ALL = {
    id: 'anonymous-session-id',
    data: { csrfToken: ROTATED_LOGOUT_ALL_CSRF_TOKEN },
}

// The module logger of auth-service (not the request logger passed in as loggerMock).
const moduleLogger = vi.hoisted(() => {
    const l: Record<string, unknown> = {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
        debug: vi.fn(),
        trace: vi.fn(),
        fatal: vi.fn(),
    }
    l['child'] = () => l
    return l as Record<'info' | 'warn' | 'error' | 'debug', ReturnType<typeof vi.fn>>
})
vi.mock('#vendor/utils/logger.js', () => ({ default: moduleLogger }))

// The WebSocket connections of a revoked session are closed by the flow that revokes it.
const closeUserConnections = vi.hoisted(() => vi.fn(() => 0))
vi.mock('#app/shared/auth/ws-session-revocation.js', () => ({
    wsSessionRevocation: { closeUserConnections },
}))

vi.mock('#app/shared/auth/password-reset-repository.js', () => ({
    passwordResetRepository: { invalidatePendingByUserId: vi.fn().mockResolvedValue(0) },
}))
vi.mock('#app/shared/auth/sms-auth-challenge-repository.js', () => ({
    smsAuthChallengeRepository: { invalidatePendingForPhoneFlow: vi.fn().mockResolvedValue(0) },
}))
vi.mock('#app/shared/user/user-repository.js', () => ({
    userRepository: userRepositoryMock,
}))
vi.mock('#app/shared/auth/totp-factor-repository.js', () => ({
    totpFactorRepository: { findByUserId: () => Promise.resolve(undefined) },
}))
vi.mock('#app/shared/auth/webauthn-credential-repository.js', () => ({
    webauthnCredentialRepository: { countByUserId: () => Promise.resolve(0) },
}))
vi.mock('#app/shared/auth/recovery-code-repository.js', () => ({
    recoveryCodeRepository: { countUnused: () => Promise.resolve(0) },
}))
vi.mock('#database/transaction.js', () => ({
    withTransaction: <T>(work: (tx: unknown) => Promise<T>): Promise<T> => work({}),
}))

vi.mock('#app/shared/user/user-transformer.js', () => ({
    userTransformer: {
        serialize: vi.fn((user: { id: bigint; email: string }) => ({
            id: String(user.id),
            email: user.email,
        })),
    },
}))

// The real module loads config/session, which needs metautil's duration().
vi.mock('#vendor/utils/session/redis-session-storage.js', () => ({
    destroyAllSessions: destroyAllSessionsMock,
}))

vi.mock('metautil', async (importOriginal) => ({
    // The real duration parser: queue job types are defined when their modules load.
    ...(await importOriginal<object>()),
    hashPassword: hashPasswordMock,
    validatePassword: validatePasswordMock,
}))

vi.mock('#app/shared/auth/generate-ws-token-service.js', () => ({
    generateWsToken: generateWsTokenMock,
}))

vi.mock('#app/realtime/get-ws-url-service.js', () => ({
    getWsUrl: vi.fn(() => 'wss://example.com/ws'),
}))

vi.mock('#app/features/auth/email-verification-service.js', () => ({
    emailVerificationService: {
        sendVerificationEmailAfterRegistration: sendVerificationEmailAfterRegistrationMock,
        sendLinkVerificationEmail: sendLinkVerificationEmailMock,
        sendVerificationEmailInBackground: sendVerificationEmailInBackgroundMock,
    },
}))

vi.mock('#app/shared/auth/auth-throttle-service.js', () => ({
    consumeAuthThrottle: consumeAuthThrottleMock,
    resetAuthThrottle: resetAuthThrottleMock,
}))

async function loadAuthService() {
    return import('./auth-service.js')
}

function restoreEnv(): void {
    for (const key of Object.keys(process.env)) {
        if (!(key in ORIGINAL_ENV)) {
            delete process.env[key]
        }
    }

    Object.assign(process.env, ORIGINAL_ENV)
}

beforeEach(() => {
    consumeAuthThrottleMock.mockReset()
    consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
    resetAuthThrottleMock.mockReset()
    resetAuthThrottleMock.mockResolvedValue(undefined)
})

afterEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    restoreEnv()
    sessionMock.sessionInfo = {
        id: 'session-id',
        data: {},
    }
})

describe('authService', () => {
    it('registers a new email user and returns a generic accepted response', async () => {
        consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
        userRepositoryMock.findByEmail.mockResolvedValue(undefined)
        hashPasswordMock.mockResolvedValue('hashed-password')
        userRepositoryMock.create.mockResolvedValue({
            id: 7n,
            email: 'user@example.com',
            sessionToken: 'session-token' as SessionToken,
        })
        sessionMock.destroySession.mockResolvedValue(undefined)

        const { authService } = await loadAuthService()
        const result = await authService.registerByEmail(
            {
                name: 'Jane',
                email: 'user@example.com',
                password: 'secret',
            },
            authMock as any,
            sessionMock as any,
            loggerMock as any,
            { ipAddress: '127.0.0.1' },
        )

        expect(Result.isOk(result)).toBe(true)
        if (Result.isOk(result)) {
            expect(result.value).toEqual({
                status: 'success',
                message:
                    'If the email can be used for registration, continue with the verification instructions sent to your inbox.',
            })
        }
        expect(sessionMock.destroySession).toHaveBeenCalledWith()
        expect(authMock.login).not.toHaveBeenCalled()
        expect(generateWsTokenMock).not.toHaveBeenCalled()
    })

    it('registers and authenticates an email user immediately when strict registration is disabled', async () => {
        process.env['AUTH_STRICT_REGISTRATION'] = 'false'
        consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
        userRepositoryMock.findByEmail.mockResolvedValue(undefined)
        hashPasswordMock.mockResolvedValue('hashed-password')
        userRepositoryMock.create.mockResolvedValue({
            id: 7n,
            email: 'user@example.com',
            sessionToken: 'session-token' as SessionToken,
        })
        sessionMock.destroySession.mockResolvedValue(undefined)
        authMock.login.mockResolvedValue({ publicId: 'p'.repeat(22) })
        generateWsTokenMock.mockResolvedValue('ws-token')

        const { authService } = await loadAuthService()
        const result = await authService.registerByEmail(
            {
                name: 'Jane',
                email: 'user@example.com',
                password: 'secret',
            },
            authMock as any,
            sessionMock as any,
            loggerMock as any,
            { ipAddress: '127.0.0.1' },
        )

        expect(Result.isOk(result)).toBe(true)
        if (Result.isOk(result)) {
            expect(result.value).toEqual({
                status: 'success',
                user: {
                    id: '7',
                    email: 'user@example.com',
                },
                wsUrl: 'wss://example.com/ws',
                wsToken: 'ws-token',
            })
        }
        expect(sendVerificationEmailAfterRegistrationMock).toHaveBeenCalledWith(7n)
        expect(sessionMock.destroySession).toHaveBeenCalledWith()
        expect(authMock.login).toHaveBeenCalledWith('7', 'session-token', expect.anything())
        expect(generateWsTokenMock).toHaveBeenCalledWith(sessionMock.sessionInfo, '7')
    })

    it('returns a generic success when register email already exists', async () => {
        consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
        hashPasswordMock.mockResolvedValue('hashed-password')
        userRepositoryMock.findByEmail.mockResolvedValue({
            id: 7n,
            email: 'user@example.com',
        })

        const { authService } = await loadAuthService()
        const result = await authService.registerByEmail(
            {
                name: 'Jane',
                email: 'user@example.com',
                password: 'secret',
            },
            authMock as any,
            sessionMock as any,
            loggerMock as any,
            { ipAddress: '127.0.0.1' },
        )

        expect(Result.isOk(result)).toBe(true)
        if (Result.isOk(result)) {
            expect(result.value).toEqual({
                status: 'success',
                message:
                    'If the email can be used for registration, continue with the verification instructions sent to your inbox.',
            })
        }
        expect(userRepositoryMock.create).not.toHaveBeenCalled()
    })

    // F2: hashing a password costs tens of milliseconds. When only a NEW address was
    // hashed, the time of the answer told an attacker whether the address was taken.
    describe('registration cost does not depend on whether the address is taken', () => {
        const HASH_MS = 40
        const register = async () => {
            const { authService } = await loadAuthService()
            const started = performance.now()
            const result = await authService.registerByEmail(
                { name: 'Jane', email: 'user@example.com', password: 'secret' },
                authMock as any,
                sessionMock as any,
                loggerMock as any,
                { ipAddress: '127.0.0.1' },
            )
            return { result, elapsed: performance.now() - started }
        }
        const slowHash = (): void => {
            hashPasswordMock.mockImplementation(
                () =>
                    new Promise((resolve) =>
                        setTimeout(() => {
                            resolve('hashed')
                        }, HASH_MS),
                    ),
            )
        }

        it('hashes the password for an address that is taken', async () => {
            consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
            hashPasswordMock.mockResolvedValue('hashed')
            userRepositoryMock.findByEmail.mockResolvedValue({ id: 7n, email: 'user@example.com' })

            await register()

            expect(hashPasswordMock).toHaveBeenCalledTimes(1)
            expect(hashPasswordMock).toHaveBeenCalledWith('secret')
        })

        it('hashes the password for a new address', async () => {
            consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
            hashPasswordMock.mockResolvedValue('hashed')
            userRepositoryMock.findByEmail.mockResolvedValue(undefined)
            userRepositoryMock.create.mockResolvedValue({
                id: 8n,
                sessionToken: 't' as SessionToken,
            })
            sessionMock.destroySession.mockResolvedValue(undefined)

            await register()

            expect(hashPasswordMock).toHaveBeenCalledTimes(1)
        })

        it('hashes before it looks the address up', async () => {
            consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
            hashPasswordMock.mockResolvedValue('hashed')
            userRepositoryMock.findByEmail.mockResolvedValue(undefined)
            userRepositoryMock.create.mockResolvedValue({
                id: 8n,
                sessionToken: 't' as SessionToken,
            })
            sessionMock.destroySession.mockResolvedValue(undefined)

            await register()

            expect(hashPasswordMock.mock.invocationCallOrder[0]).toBeLessThan(
                userRepositoryMock.findByEmail.mock.invocationCallOrder[0] ?? 0,
            )
        })

        // Not measured on the wall clock (that failed whenever the machine was busy): the hash is a
        // fake timer, and what is checked is that both answers wait for it, and are then the same.
        it('takes as long for a taken address as for a new one', async () => {
            consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
            slowHash()
            userRepositoryMock.create.mockResolvedValue({
                id: 8n,
                sessionToken: 't' as SessionToken,
            })
            sessionMock.destroySession.mockResolvedValue(undefined)
            const { authService } = await loadAuthService()

            const registerWithFakeHash = async (): Promise<{
                result: Awaited<ReturnType<typeof authService.registerByEmail>>
                settledBeforeHash: boolean
                settledAfterHash: boolean
            }> => {
                let settled = false
                const pending = authService
                    .registerByEmail(
                        { name: 'Jane', email: 'user@example.com', password: 'secret' },
                        authMock as any,
                        sessionMock as any,
                        loggerMock as any,
                        { ipAddress: '127.0.0.1' },
                    )
                    .finally(() => {
                        settled = true
                    })
                await vi.advanceTimersByTimeAsync(HASH_MS - 1)
                const settledBeforeHash = settled
                await vi.advanceTimersByTimeAsync(1)
                const result = await pending
                return { result, settledBeforeHash, settledAfterHash: settled }
            }

            vi.useFakeTimers()
            try {
                userRepositoryMock.findByEmail.mockResolvedValue({
                    id: 7n,
                    email: 'user@example.com',
                })
                const taken = await registerWithFakeHash()
                userRepositoryMock.findByEmail.mockResolvedValue(undefined)
                const fresh = await registerWithFakeHash()

                // Neither answer is ready before the hash is done ...
                expect(taken.settledBeforeHash).toBe(false)
                expect(fresh.settledBeforeHash).toBe(false)
                // ... both are ready right after it ...
                expect(taken.settledAfterHash).toBe(true)
                expect(fresh.settledAfterHash).toBe(true)
                // ... and say the same.
                expect(Result.isOk(taken.result) && taken.result.value).toEqual(
                    Result.isOk(fresh.result) && fresh.result.value,
                )
            } finally {
                vi.useRealTimers()
            }
        })

        it('does not hash when the throttle already refused', async () => {
            consumeAuthThrottleMock.mockResolvedValue({ allowed: false, count: 99 })

            await register()

            expect(hashPasswordMock).not.toHaveBeenCalled()
        })
    })

    it('returns internal error when login session establishment fails', async () => {
        consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
        userRepositoryMock.findByEmail.mockResolvedValue({
            id: 7n,
            email: 'user@example.com',
            emailVerifiedAt: new Date('2026-05-30T00:00:00.000Z'),
            password: 'hashed-password',
            sessionToken: 'session-token' as SessionToken,
        })
        validatePasswordMock.mockResolvedValue(true)
        authMock.login.mockResolvedValue(null)

        const { authService } = await loadAuthService()
        const result = await authService.login(
            {
                identifier: 'user@example.com',
                password: 'secret',
            },
            authMock as any,
            sessionMock as any,
            { ipAddress: '127.0.0.1' },
        )

        expect(Result.isError(result)).toBe(true)
        if (Result.isError(result)) {
            expect(result.error).toEqual({
                _tag: 'Internal',
                publicMessage: 'Failed to log in user',
            })
        }
        expect(generateWsTokenMock).not.toHaveBeenCalled()
        // No sign-in push when the session was not established (code-issues item 72).
        expect(securityNotice).not.toHaveBeenCalled()
    })

    it('sends a new sign-in push after a successful login', async () => {
        consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
        userRepositoryMock.findByEmail.mockResolvedValue({
            id: 7n,
            email: 'user@example.com',
            emailVerifiedAt: new Date('2026-05-30T00:00:00.000Z'),
            password: 'hashed-password',
            sessionToken: 'session-token' as SessionToken,
        })
        validatePasswordMock.mockResolvedValue(true)
        const device = { publicId: 'p'.repeat(22), ip: '127.0.0.1', userAgent: 'UA' }
        authMock.login.mockImplementation(() => {
            sessionMock.sessionInfo = { id: 'new-session', data: { device } }
            return Promise.resolve(device)
        })

        const { authService } = await loadAuthService()
        const result = await authService.login(
            { identifier: 'user@example.com', password: 'secret' },
            authMock as any,
            sessionMock as any,
            { ipAddress: '127.0.0.1' },
        )

        expect(Result.isOk(result)).toBe(true)
        // The push names the device, the mail follows its own rules.
        expect(authMock.login).toHaveBeenCalledWith('7', 'session-token', { method: 'password' })
        expect(notifyNewSignIn).toHaveBeenCalledWith(7n, device, { mail: true })
    })

    it('starts email linking for a phone-only account after re-authentication', async () => {
        userRepositoryMock.findById.mockResolvedValue({
            id: 9n,
            email: null,
            password: 'stored-password-hash',
            sessionToken: PRESENTED_TOKEN,
        })
        validatePasswordMock.mockResolvedValue(true)
        consumeAuthThrottleMock
            .mockResolvedValueOnce({ allowed: true, count: 1 })
            .mockResolvedValueOnce({ allowed: true, count: 1 })
            .mockResolvedValueOnce({ allowed: true, count: 1 })
        userRepositoryMock.emailExistsForOtherUser.mockResolvedValue(false)
        sendLinkVerificationEmailMock.mockResolvedValue(
            Result.ok({ message: 'Verification email will be sent shortly' }),
        )

        const { authService } = await loadAuthService()
        const result = await authService.startEmailLink(
            uid(9),
            {
                email: 'phone-only@example.com',
            },
            PRESENTED_TOKEN,
            sessionStillStored,
            FRESH_PASSWORD,
        )

        expect(Result.isOk(result)).toBe(true)
        // The fresh proof is checked without a counter (the password budget is spent
        // by POST /auth/reauth); the link counters follow.
        expect(consumeAuthThrottleMock).not.toHaveBeenCalledWith(
            expect.objectContaining({ scope: 'change_password_user' }),
            expect.anything(),
        )
        expect(validatePasswordMock).not.toHaveBeenCalled()
        expect(consumeAuthThrottleMock).toHaveBeenNthCalledWith(
            1,
            expect.objectContaining({
                scope: 'link_email_target',
                limit: 3,
                windowMs: 60 * 60 * 1000,
            }),
            'phone-only@example.com',
        )
        expect(consumeAuthThrottleMock).toHaveBeenNthCalledWith(
            2,
            expect.objectContaining({
                scope: 'link_email_user',
                limit: 3,
                windowMs: 60 * 60 * 1000,
            }),
            '9',
        )
        expect(consumeAuthThrottleMock).toHaveBeenNthCalledWith(
            3,
            expect.objectContaining({
                scope: 'link_email_user_cooldown',
                limit: 1,
                windowMs: 60 * 1000,
            }),
            '9',
        )
        expect(sendLinkVerificationEmailMock).toHaveBeenCalledWith(
            9n,
            'phone-only@example.com',
            PRESENTED_TOKEN,
        )
    })

    it('throttles email linking by target email', async () => {
        userRepositoryMock.findById.mockResolvedValue({
            id: 9n,
            email: null,
            password: 'stored-password-hash',
            sessionToken: PRESENTED_TOKEN,
        })
        validatePasswordMock.mockResolvedValue(true)
        // The target counter is the first one, and the one spent.
        consumeAuthThrottleMock.mockResolvedValueOnce({ allowed: false, count: 4 })

        const { authService } = await loadAuthService()
        const result = await authService.startEmailLink(
            uid(9),
            {
                email: 'victim@example.com',
            },
            PRESENTED_TOKEN,
            sessionStillStored,
            FRESH_PASSWORD,
        )

        expect(Result.isError(result)).toBe(true)
        if (Result.isError(result)) {
            expect(result.error).toEqual({
                _tag: 'RateLimited',
                message: 'Too many verification attempts. Please try again later.',
            })
        }
        expect(sendLinkVerificationEmailMock).not.toHaveBeenCalled()
    })

    it('throttles email linking by user cooldown', async () => {
        userRepositoryMock.findById.mockResolvedValue({
            id: 9n,
            email: null,
            password: 'stored-password-hash',
            sessionToken: PRESENTED_TOKEN,
        })
        validatePasswordMock.mockResolvedValue(true)
        consumeAuthThrottleMock
            .mockResolvedValueOnce({ allowed: true, count: 1 })
            .mockResolvedValueOnce({ allowed: true, count: 1 })
            .mockResolvedValueOnce({ allowed: false, count: 2 })

        const { authService } = await loadAuthService()
        const result = await authService.startEmailLink(
            uid(9),
            {
                email: 'victim@example.com',
            },
            PRESENTED_TOKEN,
            sessionStillStored,
            FRESH_PASSWORD,
        )

        expect(Result.isError(result)).toBe(true)
        if (Result.isError(result)) {
            expect(result.error).toEqual({
                _tag: 'RateLimited',
                message: 'Too many verification attempts. Please try again later.',
            })
        }
        expect(sendLinkVerificationEmailMock).not.toHaveBeenCalled()
    })

    it('returns unauthorized when login email is unknown', async () => {
        consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
        userRepositoryMock.findByEmail.mockResolvedValue(undefined)

        const { authService } = await loadAuthService()
        const result = await authService.login(
            {
                identifier: 'missing@example.com',
                password: 'secret',
            },
            authMock as any,
            sessionMock as any,
            { ipAddress: '127.0.0.1' },
        )

        expect(Result.isError(result)).toBe(true)
        if (Result.isError(result)) {
            expect(result.error).toEqual({
                _tag: 'Unauthorized',
                message: 'Invalid email or password',
            })
        }
        expect(authMock.login).not.toHaveBeenCalled()
    })

    it('returns unauthorized when login password is invalid', async () => {
        consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
        userRepositoryMock.findByEmail.mockResolvedValue({
            id: 7n,
            email: 'user@example.com',
            emailVerifiedAt: new Date('2026-05-30T00:00:00.000Z'),
            password: 'hashed-password',
            sessionToken: 'session-token' as SessionToken,
        })
        validatePasswordMock.mockResolvedValue(false)

        const { authService } = await loadAuthService()
        const result = await authService.login(
            {
                identifier: 'user@example.com',
                password: 'wrong-secret',
            },
            authMock as any,
            sessionMock as any,
            { ipAddress: '127.0.0.1' },
        )

        expect(Result.isError(result)).toBe(true)
        if (Result.isError(result)) {
            expect(result.error).toEqual({
                _tag: 'Unauthorized',
                message: 'Invalid email or password',
            })
        }
        expect(authMock.login).not.toHaveBeenCalled()
    })

    // F2: a correct password for an unverified account used to answer 400 "Email
    // verification required": an oracle for "this account exists AND this password is right".
    // It answers exactly what a wrong password answers.
    describe('login of an unverified account (strict registration)', () => {
        const unverified = {
            id: 7n,
            email: 'user@example.com',
            emailVerifiedAt: null,
            password: 'hashed-password',
            sessionToken: 'session-token' as SessionToken,
        }
        const credentials = { identifier: 'user@example.com', password: 'secret' }
        const login = async () => {
            const { authService } = await loadAuthService()
            return authService.login(credentials, authMock as any, sessionMock as any, {
                ipAddress: '127.0.0.1',
            })
        }
        // Lets the mail that is sent in the background run.
        const settle = () => new Promise<void>((resolve) => setImmediate(resolve))

        it('answers the same 401 as a wrong password, so it reveals nothing', async () => {
            consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
            userRepositoryMock.findByEmail.mockResolvedValue(unverified)
            validatePasswordMock.mockResolvedValue(false)
            const wrongPassword = await login()
            validatePasswordMock.mockResolvedValue(true)

            const unverifiedCorrect = await login()

            expect(Result.isError(unverifiedCorrect) && unverifiedCorrect.error._tag).toBe(
                'Unauthorized',
            )
            // The very same error value, not just the same kind.
            expect(Result.isError(wrongPassword) && wrongPassword.error).toEqual(
                Result.isError(unverifiedCorrect) && unverifiedCorrect.error,
            )
            expect(authMock.login).not.toHaveBeenCalled()
        })

        it('counts as a failed attempt: the per-account login budget is not reset', async () => {
            consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
            userRepositoryMock.findByEmail.mockResolvedValue(unverified)
            validatePasswordMock.mockResolvedValue(true)

            await login()

            expect(resetAuthThrottleMock).not.toHaveBeenCalled()
        })

        it('sends the verification mail again in the background, once per interval per account', async () => {
            consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
            userRepositoryMock.findByEmail.mockResolvedValue(unverified)
            validatePasswordMock.mockResolvedValue(true)

            await login()
            await settle()

            expect(consumeAuthThrottleMock).toHaveBeenCalledWith(
                throttlePolicies.loginUnverifiedResend,
                '7',
            )
            expect(sendVerificationEmailInBackgroundMock).toHaveBeenCalledWith(
                7n,
                'unverified login',
            )
        })

        it('does not send the mail again within the interval, and still answers 401', async () => {
            consumeAuthThrottleMock.mockImplementation((policy: { scope: string }) =>
                Promise.resolve({
                    allowed: policy.scope !== 'login_unverified_resend',
                    count: 1,
                }),
            )
            userRepositoryMock.findByEmail.mockResolvedValue(unverified)
            validatePasswordMock.mockResolvedValue(true)

            const result = await login()
            await settle()

            expect(Result.isError(result) && result.error._tag).toBe('Unauthorized')
            expect(sendVerificationEmailInBackgroundMock).not.toHaveBeenCalled()
        })

        // feat-203 (security review 2026-11-12, L-2): the interval alone let somebody who
        // registered another person's address have it mailed 12 times an hour, 288 a day.
        it('spends the hourly and the daily budget of the resend button, in that order', async () => {
            userRepositoryMock.findByEmail.mockResolvedValue(unverified)
            validatePasswordMock.mockResolvedValue(true)

            await login()
            await settle()

            const resendScopes = consumeAuthThrottleMock.mock.calls
                .map(([policy, key]) => [(policy as { scope: string }).scope, key])
                .filter(([scope]) =>
                    [
                        'login_unverified_resend',
                        'resend_verification_user',
                        'verification_mail_user_daily',
                    ].includes(String(scope)),
                )
            expect(resendScopes).toEqual([
                ['login_unverified_resend', '7'],
                ['resend_verification_user', '7'],
                ['verification_mail_user_daily', '7'],
            ])
            expect(sendVerificationEmailInBackgroundMock).toHaveBeenCalledTimes(1)
        })

        it.each(['resend_verification_user', 'verification_mail_user_daily'])(
            'sends no mail once the %s budget is spent, and still answers 401',
            async (spent) => {
                consumeAuthThrottleMock.mockImplementation((policy: { scope: string }) =>
                    Promise.resolve({ allowed: policy.scope !== spent, count: 9 }),
                )
                userRepositoryMock.findByEmail.mockResolvedValue(unverified)
                validatePasswordMock.mockResolvedValue(true)

                const result = await login()
                await settle()

                expect(Result.isError(result) && result.error._tag).toBe('Unauthorized')
                expect(sendVerificationEmailInBackgroundMock).not.toHaveBeenCalled()
            },
        )

        it('does not touch the hourly or daily budget inside the interval', async () => {
            consumeAuthThrottleMock.mockImplementation((policy: { scope: string }) =>
                Promise.resolve({
                    allowed: policy.scope !== 'login_unverified_resend',
                    count: 1,
                }),
            )
            userRepositoryMock.findByEmail.mockResolvedValue(unverified)
            validatePasswordMock.mockResolvedValue(true)

            await login()
            await settle()

            const scopes = consumeAuthThrottleMock.mock.calls.map(
                ([policy]) => (policy as { scope: string }).scope,
            )
            expect(scopes).not.toContain('resend_verification_user')
            expect(scopes).not.toContain('verification_mail_user_daily')
        })

        it('answers 401 even when the resend cannot be arranged (Redis down)', async () => {
            consumeAuthThrottleMock.mockImplementation((policy: { scope: string }) =>
                policy.scope === 'login_unverified_resend'
                    ? Promise.reject(new Error('Command timed out'))
                    : Promise.resolve({ allowed: true, count: 1 }),
            )
            userRepositoryMock.findByEmail.mockResolvedValue(unverified)
            validatePasswordMock.mockResolvedValue(true)

            const result = await login()
            await settle()

            expect(Result.isError(result) && result.error._tag).toBe('Unauthorized')
            expect(sendVerificationEmailInBackgroundMock).not.toHaveBeenCalled()
        })

        it('does not wait for the mail: the answer does not depend on it', async () => {
            consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
            userRepositoryMock.findByEmail.mockResolvedValue(unverified)
            validatePasswordMock.mockResolvedValue(true)
            sendVerificationEmailInBackgroundMock.mockReturnValue(new Promise(() => undefined))

            const result = await login()

            expect(Result.isError(result) && result.error._tag).toBe('Unauthorized')
        })

        it('sends nothing for a wrong password (the mail is for the owner, who knows it)', async () => {
            consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
            userRepositoryMock.findByEmail.mockResolvedValue(unverified)
            validatePasswordMock.mockResolvedValue(false)

            await login()
            await settle()

            expect(sendVerificationEmailInBackgroundMock).not.toHaveBeenCalled()
        })
    })

    it('allows email password login for unverified users when strict registration is disabled', async () => {
        consumeAuthThrottleMock.mockResolvedValue({ allowed: true, count: 1 })
        process.env['AUTH_STRICT_REGISTRATION'] = 'false'
        userRepositoryMock.findByEmail.mockResolvedValue({
            id: 7n,
            email: 'user@example.com',
            emailVerifiedAt: null,
            password: 'hashed-password',
            sessionToken: 'session-token' as SessionToken,
        })
        validatePasswordMock.mockResolvedValue(true)
        authMock.login.mockResolvedValue({ publicId: 'p'.repeat(22) })
        generateWsTokenMock.mockResolvedValue('ws-token')

        const { authService } = await loadAuthService()
        const result = await authService.login(
            {
                identifier: 'user@example.com',
                password: 'secret',
            },
            authMock as any,
            sessionMock as any,
            { ipAddress: '127.0.0.1' },
        )

        expect(Result.isOk(result)).toBe(true)
        expect(authMock.login).toHaveBeenCalledWith('7', 'session-token', expect.anything())
    })

    it('renewSession logs the same user into a new session and returns its token', async () => {
        sessionMock.sessionInfo = {
            id: 'signed-in-session-id',
            data: {
                userId: '7',
                userToken: 'user-session-token' as SessionToken,
                csrfToken: 'x'.repeat(43),
            },
        }
        authMock.login.mockImplementation(async () => {
            sessionMock.sessionInfo = {
                id: 'renewed-session-id',
                data: { csrfToken: ROTATED_LOGOUT_CSRF_TOKEN },
            }
            return true
        })

        const { authService } = await loadAuthService()
        const result = await authService.renewSession(authMock as any, sessionMock as any)

        expect(authMock.login).toHaveBeenCalledWith(
            '7',
            'user-session-token',
            expect.anything(),
            undefined,
        )
        expect(generateWsTokenMock).toHaveBeenCalledWith(
            expect.objectContaining({ id: 'renewed-session-id' }),
            '7',
        )
        expect(Result.isOk(result) && result.value).toEqual({
            csrfToken: ROTATED_LOGOUT_CSRF_TOKEN,
            wsUrl: 'wss://example.com/ws',
            wsToken: expect.any(String),
        })
    })

    it('renewSession refuses an anonymous session', async () => {
        sessionMock.sessionInfo = { id: 'anonymous-session-id', data: {} }

        const { authService } = await loadAuthService()
        const result = await authService.renewSession(authMock as any, sessionMock as any)

        expect(Result.isError(result)).toBe(true)
        expect(authMock.login).not.toHaveBeenCalled()
    })

    // ADR 0002: a credential change rotates users.sessionToken; the renewed session is
    // issued under the new one, not under the token it replaces.
    it('renewSession issues the new session under a rotated user token', async () => {
        sessionMock.sessionInfo = {
            id: 'signed-in-session-id',
            data: {
                userId: '7',
                userToken: 'old-user-token' as SessionToken,
                csrfToken: 'x'.repeat(43),
            },
        }
        authMock.login.mockImplementation(async () => {
            sessionMock.sessionInfo = {
                id: 'renewed-session-id',
                data: { csrfToken: ROTATED_LOGOUT_CSRF_TOKEN },
            }
            return true
        })

        const { authService } = await loadAuthService()
        const result = await authService.renewSession(
            authMock as any,
            sessionMock as any,
            'rotated-user-token',
        )

        expect(Result.isOk(result)).toBe(true)
        expect(authMock.login).toHaveBeenCalledWith(
            '7',
            'rotated-user-token',
            expect.anything(),
            undefined,
        )
    })

    describe('logoutAll rotates the sessionToken first (ADR 0002)', () => {
        it('rotates users.sessionToken before it deletes the records', async () => {
            const order: string[] = []
            userRepositoryMock.updateIfSessionToken.mockImplementation(async () => {
                order.push('rotate')
                return { id: 7n }
            })
            authMock.logoutAll.mockImplementation(async () => {
                order.push('delete records')
                return { deleted: 2, complete: true }
            })

            const { authService } = await loadAuthService()
            await authService.logoutAll(authMock as any, sessionMock as any, testUserActor())

            expect(order).toEqual(['rotate', 'delete records'])
            expect(userRepositoryMock.updateIfSessionToken).toHaveBeenCalledWith(
                7n,
                PRESENTED_TOKEN,
                { sessionToken: expect.stringMatching(/^[\w-]{21}$/) },
                expect.anything(),
            )
            expect(userRepositoryMock.update).not.toHaveBeenCalled()
        })

        it('fails without touching Redis when the rotation fails', async () => {
            userRepositoryMock.updateIfSessionToken.mockRejectedValue(new Error('db down'))

            const { authService } = await loadAuthService()
            // ADR 0004: the failure propagates; the transport answers 500 / 503.
            await expect(
                authService.logoutAll(authMock as any, sessionMock as any, testUserActor()),
            ).rejects.toThrow()
            expect(authMock.logoutAll).not.toHaveBeenCalled()
            expect(securityNotice).not.toHaveBeenCalled()
        })

        // After the rotation the sessions are revoked; the cleanup is memory and
        // cannot turn the answer into an error.
        it('succeeds when the cleanup stops after the rotation: partial count, warning, notice', async () => {
            userRepositoryMock.updateIfSessionToken.mockResolvedValue({ id: 7n })
            authMock.logoutAll.mockImplementation(async () => {
                sessionMock.sessionInfo = ANONYMOUS_AFTER_LOGOUT_ALL
                return { deleted: 2, complete: false }
            })

            const { authService } = await loadAuthService()
            const result = await authService.logoutAll(
                authMock as any,
                sessionMock as any,
                testUserActor(),
            )

            expect(Result.isOk(result)).toBe(true)
            if (Result.isOk(result)) {
                expect(result.value).toEqual({
                    status: 'success',
                    deletedCount: 2,
                    csrfToken: ROTATED_LOGOUT_ALL_CSRF_TOKEN,
                })
            }
            expect(moduleLogger.warn).toHaveBeenCalledWith(
                expect.objectContaining({ userId: '7', deleted: 2 }),
                expect.stringContaining('not every session record was deleted'),
            )
            expect(moduleLogger.error).not.toHaveBeenCalled()
            expect(securityNotice).toHaveBeenCalledWith(7n, 'logout_all')
        })

        it('succeeds when the cleanup throws after the rotation: error logged, notice sent', async () => {
            userRepositoryMock.updateIfSessionToken.mockResolvedValue({ id: 7n })
            const bug = new Error('bug in cleanup')
            // RequestSession issues the anonymous session in `finally`, also on a throw.
            authMock.logoutAll.mockImplementation(async () => {
                sessionMock.sessionInfo = ANONYMOUS_AFTER_LOGOUT_ALL
                throw bug
            })

            const { authService } = await loadAuthService()
            const result = await authService.logoutAll(
                authMock as any,
                sessionMock as any,
                testUserActor(),
            )

            expect(Result.isOk(result)).toBe(true)
            if (Result.isOk(result)) {
                expect(result.value).toEqual({
                    status: 'success',
                    deletedCount: 0,
                    csrfToken: ROTATED_LOGOUT_ALL_CSRF_TOKEN,
                })
            }
            // One logger.error: the transport sends it to Sentry, no separate capture.
            expect(moduleLogger.error).toHaveBeenCalledTimes(1)
            expect(moduleLogger.error).toHaveBeenCalledWith(
                { err: bug, userId: '7' },
                expect.stringContaining('deleting the session records failed'),
            )
            expect(securityNotice).toHaveBeenCalledWith(7n, 'logout_all')
        })

        // A request let in before a revocation must not rotate the new token away.
        it('refuses a request without a presented token: 401 session_revoked, nothing rotated', async () => {
            authMock.getPresentedUserToken.mockReturnValueOnce(undefined)
            userRepositoryMock.findSessionToken.mockResolvedValue('current-token')

            const { authService } = await loadAuthService()
            const result = await authService.logoutAll(
                authMock as any,
                sessionMock as any,
                testUserActor(),
            )

            expect(Result.isError(result)).toBe(true)
            if (Result.isError(result)) expect(result.error).toEqual(SESSION_REVOKED_ERROR)
            expect(userRepositoryMock.updateIfSessionToken).not.toHaveBeenCalled()
            expect(userRepositoryMock.update).not.toHaveBeenCalled()
            expect(authMock.logoutAll).not.toHaveBeenCalled()
            expect(securityNotice).not.toHaveBeenCalled()
        })

        it('answers 401 session_revoked when the token was rotated before the conditional write', async () => {
            userRepositoryMock.updateIfSessionToken.mockResolvedValue(undefined)
            userRepositoryMock.findSessionToken.mockResolvedValue('rotated-by-a-claim')

            const { authService } = await loadAuthService()
            const result = await authService.logoutAll(
                authMock as any,
                sessionMock as any,
                testUserActor(),
            )

            expect(Result.isError(result)).toBe(true)
            if (Result.isError(result)) expect(result.error).toEqual(SESSION_REVOKED_ERROR)
            expect(userRepositoryMock.updateIfSessionToken).toHaveBeenCalledWith(
                7n,
                PRESENTED_TOKEN,
                { sessionToken: expect.any(String) },
                expect.anything(),
            )
            expect(userRepositoryMock.findSessionToken).toHaveBeenCalledWith(7n)
            expect(authMock.logoutAll).not.toHaveBeenCalled()
            expect(securityNotice).not.toHaveBeenCalled()
        })

        it('answers not found when the user is gone', async () => {
            userRepositoryMock.updateIfSessionToken.mockResolvedValue(undefined)
            userRepositoryMock.findSessionToken.mockResolvedValue(undefined)

            const { authService } = await loadAuthService()
            const result = await authService.logoutAll(
                authMock as any,
                sessionMock as any,
                testUserActor(),
            )

            expect(Result.isError(result)).toBe(true)
            if (Result.isError(result)) expect(result.error._tag).toBe('NotFound')
            expect(authMock.logoutAll).not.toHaveBeenCalled()
        })
    })

    it('returns the rotated CSRF token after logout mutates the session', async () => {
        authMock.logout.mockImplementation(async () => {
            sessionMock.sessionInfo = {
                id: 'anonymous-session-id',
                data: { csrfToken: ROTATED_LOGOUT_CSRF_TOKEN },
            }
            return true
        })

        const { authService } = await loadAuthService()
        const result = await authService.logout(authMock as any, sessionMock as any)

        expect(Result.isOk(result)).toBe(true)
        if (Result.isOk(result)) {
            expect(result.value).toEqual({
                status: 'success',
                csrfToken: ROTATED_LOGOUT_CSRF_TOKEN,
            })
        }
    })

    describe('WebSocket connections close with the session (feat-195)', () => {
        it('logout closes the connections of the session that logged out, not the others', async () => {
            authMock.logout.mockImplementation(async () => {
                sessionMock.sessionInfo = {
                    id: 'anonymous-session-id',
                    data: { csrfToken: ROTATED_LOGOUT_CSRF_TOKEN },
                }
                return true
            })
            const signedInSessionId = sessionMock.sessionInfo.id

            const { authService } = await loadAuthService()
            await authService.logout(authMock as any, sessionMock as any)

            expect(closeUserConnections).toHaveBeenCalledTimes(1)
            expect(closeUserConnections).toHaveBeenCalledWith(7n, {
                sessionId: signedInSessionId,
            })
        })

        it('logout of an anonymous session closes nothing', async () => {
            authMock.getUserId.mockReturnValueOnce(null as any)
            authMock.logout.mockResolvedValue(true)

            const { authService } = await loadAuthService()
            await authService.logout(authMock as any, sessionMock as any)

            expect(closeUserConnections).not.toHaveBeenCalled()
        })

        it('logoutAll closes every connection of the user, after the rotation', async () => {
            const order: string[] = []
            userRepositoryMock.updateIfSessionToken.mockImplementation(async () => {
                order.push('rotate')
                return { id: 7n }
            })
            closeUserConnections.mockImplementation(() => {
                order.push('close sockets')
                return 1
            })

            const { authService } = await loadAuthService()
            await authService.logoutAll(authMock as any, sessionMock as any, testUserActor())

            expect(order).toEqual(['rotate', 'close sockets'])
            expect(closeUserConnections).toHaveBeenCalledWith(7n)
        })

        it('logoutAll that lost to another revocation closes nothing', async () => {
            userRepositoryMock.updateIfSessionToken.mockResolvedValue(undefined)
            userRepositoryMock.findSessionToken.mockResolvedValue('rotated-elsewhere')

            const { authService } = await loadAuthService()
            const result = await authService.logoutAll(
                authMock as any,
                sessionMock as any,
                testUserActor(),
            )

            expect(Result.isError(result)).toBe(true)
            expect(closeUserConnections).not.toHaveBeenCalled()
        })

        it('changePassword closes the connections of every other session once the password is written', async () => {
            userRepositoryMock.findById.mockResolvedValue({
                id: 7n,
                password: 'stored-hash',
                sessionToken: 'previous-session-token' as SessionToken,
            })
            validatePasswordMock.mockResolvedValue(true)
            hashPasswordMock.mockResolvedValue('new-hash')
            userRepositoryMock.changePasswordIfCurrent.mockResolvedValue({ id: 7n })
            destroyAllSessionsMock.mockResolvedValue({ deleted: 2, complete: true })

            const { authService } = await loadAuthService()
            const result = await authService.changePassword(
                uid(7),
                { newPassword: 'new-secret' },
                'previous-session-token' as SessionToken,
                sessionStillStored,
                'asking-session',
                testUserActor(),
                FRESH_PASSWORD,
            )

            expect(Result.isOk(result)).toBe(true)
            expect(closeUserConnections).toHaveBeenCalledTimes(1)
            // Not the session that asked; the controller renews it first.
            expect(closeUserConnections).toHaveBeenCalledWith(7n, {
                exceptSessionId: 'asking-session',
            })
        })

        it('changePassword without a session id closes every connection of the user', async () => {
            userRepositoryMock.findById.mockResolvedValue({
                id: 7n,
                password: 'stored-hash',
                sessionToken: 'previous-session-token' as SessionToken,
            })
            validatePasswordMock.mockResolvedValue(true)
            hashPasswordMock.mockResolvedValue('new-hash')
            userRepositoryMock.changePasswordIfCurrent.mockResolvedValue({ id: 7n })
            destroyAllSessionsMock.mockResolvedValue({ deleted: 2, complete: true })

            const { authService } = await loadAuthService()
            await authService.changePassword(
                uid(7),
                { newPassword: 'new-secret' },
                'previous-session-token' as SessionToken,
                sessionStillStored,
                undefined,
                testUserActor(),
                FRESH_PASSWORD,
            )

            expect(closeUserConnections).toHaveBeenCalledWith(7n, {})
        })

        it('changePassword that changed nothing closes nothing', async () => {
            userRepositoryMock.findById.mockResolvedValue({
                id: 7n,
                password: 'stored-hash',
                sessionToken: 'previous-session-token' as SessionToken,
            })
            validatePasswordMock.mockResolvedValue(true)
            hashPasswordMock.mockResolvedValue('new-hash')
            userRepositoryMock.changePasswordIfCurrent.mockResolvedValue(undefined)

            const { authService } = await loadAuthService()
            const result = await authService.changePassword(
                uid(7),
                { newPassword: 'new-secret' },
                'previous-session-token' as SessionToken,
                sessionStillStored,
                undefined,
                testUserActor(),
                FRESH_PASSWORD,
            )

            expect(Result.isError(result)).toBe(true)
            expect(closeUserConnections).not.toHaveBeenCalled()
        })
    })

    it('returns the rotated CSRF token after logoutAll mutates the session', async () => {
        userRepositoryMock.updateIfSessionToken.mockResolvedValue({ id: 7n })
        authMock.logoutAll.mockImplementation(async () => {
            sessionMock.sessionInfo = {
                id: 'anonymous-session-id',
                data: { csrfToken: ROTATED_LOGOUT_ALL_CSRF_TOKEN },
            }
            return { deleted: 3, complete: true }
        })

        const { authService } = await loadAuthService()
        const result = await authService.logoutAll(
            authMock as any,
            sessionMock as any,
            testUserActor(),
        )

        expect(Result.isOk(result)).toBe(true)
        if (Result.isOk(result)) {
            expect(result.value).toEqual({
                status: 'success',
                deletedCount: 3,
                csrfToken: ROTATED_LOGOUT_ALL_CSRF_TOKEN,
            })
        }
        // Security push after a successful logout-all (code-issues item 72).
        expect(securityNotice).toHaveBeenCalledWith(7n, 'logout_all')
    })

    it('returns not found when changePassword user is missing', async () => {
        userRepositoryMock.findById.mockResolvedValue(undefined)

        const { authService } = await loadAuthService()
        const result = await authService.changePassword(
            uid(7),
            { newPassword: 'new-secret' },
            PRESENTED_TOKEN,
            sessionStillStored,
            undefined,
            testUserActor(),
            FRESH_PASSWORD,
        )

        expect(Result.isError(result)).toBe(true)
        if (Result.isError(result)) {
            expect(result.error).toEqual({
                _tag: 'NotFound',
                resource: 'User',
                message: 'User not found',
            })
        }
        expect(userRepositoryMock.update).not.toHaveBeenCalled()
        expect(userRepositoryMock.changePasswordIfCurrent).not.toHaveBeenCalled()
    })

    describe('changePassword rotates the sessionToken (ADR 0002)', () => {
        const arrangeUser = (): void => {
            userRepositoryMock.findById.mockResolvedValue({
                id: 7n,
                password: 'stored-hash',
                sessionToken: 'previous-session-token' as SessionToken,
            })
            validatePasswordMock.mockResolvedValue(true)
            hashPasswordMock.mockResolvedValue('new-hash')
            userRepositoryMock.changePasswordIfCurrent.mockResolvedValue({ id: 7n })
            destroyAllSessionsMock.mockResolvedValue({ deleted: 2, complete: true })
        }
        // Not a default parameter: `change(undefined)` must present no token.
        const change = async (
            ...args: [
                presented?: SessionToken | undefined,
                sessionAuth?: SessionAuthState | undefined,
            ]
        ) => {
            const presented = args.length === 0 ? 'previous-session-token' : args[0]
            const sessionAuth = args.length < 2 ? FRESH_PASSWORD : args[1]
            const { authService } = await loadAuthService()
            return authService.changePassword(
                uid(7),
                { newPassword: 'new-secret' },
                presented as SessionToken | undefined,
                sessionStillStored,
                undefined,
                testUserActor(),
                sessionAuth,
            )
        }

        it('writes the new hash and a rotated token in one conditional update', async () => {
            arrangeUser()

            const result = await change()

            expect(userRepositoryMock.changePasswordIfCurrent).toHaveBeenCalledWith(
                7n,
                'stored-hash',
                'previous-session-token',
                { password: 'new-hash', sessionToken: expect.stringMatching(/^[\w-]{21}$/) },
                expect.anything(),
            )
            expect(userRepositoryMock.update).not.toHaveBeenCalled()
            expect(Result.isOk(result)).toBe(true)
            if (Result.isOk(result)) {
                const call = userRepositoryMock.changePasswordIfCurrent.mock.calls[0]
                expect(result.value.sessionToken).toBe(call?.[3].sessionToken)
                expect(result.value.sessionToken).not.toBe('previous-session-token')
            }
            expect(securityNotice).toHaveBeenCalledWith(7n, 'password_changed')
        })

        it('deletes the records of the previous token', async () => {
            arrangeUser()

            await change()

            expect(destroyAllSessionsMock).toHaveBeenCalledWith('previous-session-token')
        })

        it('still succeeds when the Redis cleanup fails: the rotation is the revocation', async () => {
            arrangeUser()
            destroyAllSessionsMock.mockRejectedValue(new Error('redis down'))

            const result = await change()

            expect(destroyAllSessionsMock).toHaveBeenCalledWith('previous-session-token')
            expect(Result.isOk(result)).toBe(true)
            expect(securityNotice).toHaveBeenCalledWith(7n, 'password_changed')
        })

        it('answers a conflict when another request changed the password first', async () => {
            arrangeUser()
            userRepositoryMock.changePasswordIfCurrent.mockResolvedValue(undefined)
            // The re-read after the lost write finds another password (and its rotation).
            userRepositoryMock.findById.mockResolvedValueOnce({
                id: 7n,
                password: 'stored-hash',
                sessionToken: 'previous-session-token' as SessionToken,
            })
            userRepositoryMock.findById.mockResolvedValueOnce({
                id: 7n,
                password: 'hash-of-the-other-change',
                sessionToken: 'token-of-the-other-change' as SessionToken,
            })

            const result = await change()

            expect(Result.isError(result)).toBe(true)
            if (Result.isError(result)) expect(result.error._tag).toBe('Conflict')
            expect(destroyAllSessionsMock).not.toHaveBeenCalled()
            expect(securityNotice).not.toHaveBeenCalled()
        })

        // The password in the form is gone; a fresh proof of the session
        // allows the change, and its absence answers 403 reauth_required.
        it.each([
            ['no auth state (a session from before feat-245)', undefined],
            ['no password mark', { ...FRESH_PASSWORD, verified: {} }],
            [
                'a password mark older than the window',
                {
                    ...FRESH_PASSWORD,
                    verified: { pwd: new Date(Date.now() - 301_000).toISOString() },
                },
            ],
        ])(
            'answers 403 reauth_required for %s and touches neither the password nor the sessions',
            async (_name, sessionAuth) => {
                arrangeUser()

                const result = await change('previous-session-token' as SessionToken, sessionAuth)

                expect(Result.isError(result)).toBe(true)
                if (Result.isError(result)) {
                    expect(result.error).toMatchObject({
                        _tag: 'Forbidden',
                        reason: 'reauth_required',
                        details: { kind: 'reauth_required', proofs: ['password'] },
                    })
                }
                expect(hashPasswordMock).not.toHaveBeenCalled()
                expect(userRepositoryMock.changePasswordIfCurrent).not.toHaveBeenCalled()
                expect(destroyAllSessionsMock).not.toHaveBeenCalled()
                expect(securityNotice).not.toHaveBeenCalled()
            },
        )

        it('spends no password budget: the step-up of POST /auth/reauth did', async () => {
            arrangeUser()

            const result = await change()

            expect(Result.isOk(result)).toBe(true)
            expect(validatePasswordMock).not.toHaveBeenCalled()
            expect(consumeAuthThrottleMock).not.toHaveBeenCalled()
        })

        // The row read may already be the one a claim or a logout-all left.
        it.each([
            ['no presented token', undefined],
            ['a presented token that is no longer current', 'stale-session-token'],
        ])('refuses %s with 401 session_revoked and writes nothing', async (_name, presented) => {
            arrangeUser()

            const result = await change(presented as SessionToken | undefined)

            expect(Result.isError(result)).toBe(true)
            if (Result.isError(result)) expect(result.error).toEqual(SESSION_REVOKED_ERROR)
            expect(validatePasswordMock).not.toHaveBeenCalled()
            expect(userRepositoryMock.changePasswordIfCurrent).not.toHaveBeenCalled()
            expect(userRepositoryMock.update).not.toHaveBeenCalled()
            expect(destroyAllSessionsMock).not.toHaveBeenCalled()
            expect(securityNotice).not.toHaveBeenCalled()
        })

        it('answers 401 session_revoked when only the token was rotated before the write', async () => {
            arrangeUser()
            userRepositoryMock.changePasswordIfCurrent.mockResolvedValue(undefined)
            userRepositoryMock.findById.mockResolvedValueOnce({
                id: 7n,
                password: 'stored-hash',
                sessionToken: 'previous-session-token' as SessionToken,
            })
            // The re-read: same password, the token rotated by a logout-all elsewhere.
            userRepositoryMock.findById.mockResolvedValueOnce({
                id: 7n,
                password: 'stored-hash',
                sessionToken: 'rotated-elsewhere' as SessionToken,
            })

            const result = await change()

            expect(Result.isError(result)).toBe(true)
            if (Result.isError(result)) expect(result.error).toEqual(SESSION_REVOKED_ERROR)
            expect(userRepositoryMock.findById).toHaveBeenCalledTimes(2)
            expect(destroyAllSessionsMock).not.toHaveBeenCalled()
            expect(securityNotice).not.toHaveBeenCalled()
        })

        it('answers not found when the user is gone by the re-read after a lost write', async () => {
            arrangeUser()
            userRepositoryMock.changePasswordIfCurrent.mockResolvedValue(undefined)
            userRepositoryMock.findById.mockResolvedValueOnce({
                id: 7n,
                password: 'stored-hash',
                sessionToken: 'previous-session-token' as SessionToken,
            })
            userRepositoryMock.findById.mockResolvedValueOnce(undefined)

            const result = await change()

            expect(Result.isError(result)).toBe(true)
            if (Result.isError(result)) expect(result.error._tag).toBe('NotFound')
            expect(destroyAllSessionsMock).not.toHaveBeenCalled()
        })
    })
})

describe('startEmailLink session guard (feat-096)', () => {
    it.each([
        ['no presented token', undefined],
        ['a presented token that is no longer current', 'stale-session-token'],
    ])('refuses %s with 401 session_revoked and sends nothing', async (_name, presented) => {
        userRepositoryMock.findById.mockResolvedValue({
            id: 9n,
            email: null,
            password: 'stored-password-hash',
            sessionToken: PRESENTED_TOKEN,
        })
        validatePasswordMock.mockResolvedValue(true)

        const { authService } = await loadAuthService()
        const result = await authService.startEmailLink(
            uid(9),
            { email: 'phone-only@example.com' },
            presented as SessionToken | undefined,
            sessionStillStored,
            FRESH_PASSWORD,
        )

        expect(Result.isError(result)).toBe(true)
        if (Result.isError(result)) expect(result.error).toEqual(SESSION_REVOKED_ERROR)
        expect(validatePasswordMock).not.toHaveBeenCalled()
        expect(consumeAuthThrottleMock).not.toHaveBeenCalled()
        expect(sendLinkVerificationEmailMock).not.toHaveBeenCalled()
    })
})

describe('auth throttle fail-closed (email link)', () => {
    it('rejects email linking without sending the verification email', async () => {
        consumeAuthThrottleMock.mockReset()
        consumeAuthThrottleMock.mockRejectedValue(new Error('redis down'))
        userRepositoryMock.findById.mockResolvedValue({
            id: 9n,
            email: null,
            password: 'stored-password-hash',
            sessionToken: PRESENTED_TOKEN,
        })
        validatePasswordMock.mockResolvedValue(true)

        const { authService } = await loadAuthService()
        await expect(
            authService.startEmailLink(
                uid(9),
                {
                    email: 'phone-only@example.com',
                },
                PRESENTED_TOKEN,
                sessionStillStored,
                FRESH_PASSWORD,
            ),
        ).rejects.toThrow()
        expect(consumeAuthThrottleMock).toHaveBeenCalledTimes(1)
        expect(sendLinkVerificationEmailMock).not.toHaveBeenCalled()
    })
})

describe('authService while Redis is unavailable', () => {
    const LOGIN_INPUT = { identifier: 'user@example.com', password: 'secret' }
    const LOGIN_CONTEXT = { ipAddress: '127.0.0.1' }

    const arrangeLogin = (): void => {
        userRepositoryMock.findByEmail.mockResolvedValue({
            id: 7n,
            email: 'user@example.com',
            emailVerifiedAt: new Date('2026-05-30T00:00:00.000Z'),
            password: 'hashed-password',
            sessionToken: 'session-token' as SessionToken,
        })
        validatePasswordMock.mockResolvedValue(true)
    }

    const operations: [
        string,
        () => void,
        (s: Awaited<ReturnType<typeof loadAuthService>>['authService']) => Promise<unknown>,
    ][] = [
        [
            'login',
            () => {
                arrangeLogin()
            },
            (s) => s.login(LOGIN_INPUT, authMock as any, sessionMock as any, LOGIN_CONTEXT),
        ],
        [
            'WS token generation during login',
            () => {
                arrangeLogin()
                authMock.login.mockResolvedValue({ publicId: 'p'.repeat(22) })
            },
            (s) => s.login(LOGIN_INPUT, authMock as any, sessionMock as any, LOGIN_CONTEXT),
        ],
        // logoutAll is not here: after the rotation a cleanup failure answers success
        // (feat-101, see 'logoutAll rotates the sessionToken first').
        ['logout', () => {}, (s) => s.logout(authMock as any, sessionMock as any)],
    ]

    const failWith = (name: string, err: Error): void => {
        if (name.startsWith('WS token')) generateWsTokenMock.mockRejectedValue(err)
        else if (name === 'login') authMock.login.mockRejectedValue(err)
        else authMock.logout.mockRejectedValue(err)
    }

    it.each(operations)(
        '%s: RedisUnavailableError → 503 service_unavailable with Retry-After',
        async (name, arrange, run) => {
            const { RedisUnavailableError } =
                await import('#vendor/utils/network/errors/redis-unavailable-error.js')
            arrange()
            failWith(
                name,
                new RedisUnavailableError('Redis command failed', {
                    cause: new Error('Command timed out'),
                }),
            )
            const { authService } = await loadAuthService()

            // ADR 0004: the failure propagates and the transport answers (classifyError).
            // Imported after resetModules, so the error class is the one the service threw.
            const { classifiedErrorBody, classifyError } =
                await import('#vendor/utils/network/errors/classify-error.js')
            const thrown = await run(authService).then(
                () => undefined,
                (err: unknown) => err,
            )

            expect(thrown).toBeInstanceOf(Error)
            const classified = classifyError(thrown)
            expect(classified.status).toBe(503)
            expect(classified.headers).toEqual({ 'Retry-After': '1' })
            expect(classifiedErrorBody(classified)).toEqual({
                code: 'service_unavailable',
                message: 'Service temporarily unavailable. Try again later.',
            })
            // No ioredis text.
            expect(classified.message).not.toMatch(/timed out|Failed to/)
        },
    )

    it.each(operations)('%s: any other error → 500 as before', async (name, arrange, run) => {
        arrange()
        failWith(name, new Error('boom'))
        const { authService } = await loadAuthService()

        const { classifyError } = await import('#vendor/utils/network/errors/classify-error.js')
        const thrown = await run(authService).then(
            () => undefined,
            (err: unknown) => err,
        )

        expect(thrown).toBeInstanceOf(Error)
        const classified = classifyError(thrown)
        expect(classified.status).toBe(500)
        expect(classified.headers).toEqual({})
    })
})
