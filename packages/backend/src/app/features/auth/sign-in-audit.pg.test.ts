import { createHash, randomUUID } from 'node:crypto'
import type { NormalizedEmail } from '#app/shared/domain/email.js'
import type { TokenHash } from '#app/shared/domain/secrets.js'
import type { OtpCode, SessionToken } from '#app/shared/domain/secrets.js'
import type { OneTimeTokenRowId } from '#app/shared/domain/ids.js'

import { asc, eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { SessionAuthState } from 'shared/mfa'
import { hasPg } from '../../../test-support/pg-test-db.js'
import { describeIf } from '../../../test-support/describe-if.js'
import { auditLogLines, testAdminActor } from '../../../test-support/audit-actor.js'
import type { UserId } from '#app/shared/domain/ids.js'

// feat-235 on a real PostgreSQL: every change of the ways into an account and
// every mass revocation of its sessions writes exactly its events, with the right kind of actor
// and proof, in the transaction of the change; a failed insert rolls the change back and leaves
// the one-time proof usable. Mail, push and Redis are stubbed. The OAuth links:
// features/oauth/oauth-audit.pg.test.ts (the `oauth` module).

const silent = vi.hoisted(() => {
    const logger = {
        error: () => undefined,
        warn: () => undefined,
        info: () => undefined,
        debug: () => undefined,
        child: (): unknown => logger,
    }
    return logger
})
const mail = vi.hoisted(() => ({ sent: [] as { to: string; text: string }[] }))

vi.mock('#logger', () => ({ default: silent }))
vi.mock('#vendor/utils/logger.js', () => ({ default: silent }))
vi.mock('#app/shared/auth/auth-throttle-service.js', () => ({
    consumeAuthThrottle: () => Promise.resolve({ allowed: true, count: 1 }),
    resetAuthThrottle: () => Promise.resolve(undefined),
}))
vi.mock('#app/features/notifications/user-notification-service.js', () => ({
    userNotificationService: { security: vi.fn(), supportReply: vi.fn() },
}))
vi.mock('#vendor/utils/session/redis-session-storage.js', () => ({
    destroyAllSessions: () => Promise.resolve({ deleted: 0, complete: true }),
}))
vi.mock('#app/shared/notifications/email-service.js', async () => {
    const { Result: R } = await import('better-result')
    return {
        emailService: {
            send: (message: { to: string; text: string }) => {
                mail.sent.push({ to: message.to, text: message.text })
                return Promise.resolve(R.ok({ id: 'mail' }))
            },
        },
    }
})

const sha256 = (value: string): TokenHash =>
    createHash('sha256').update(value).digest('hex') as TokenHash
const sessionStillStored = (): Promise<boolean> => Promise.resolve(true)
// feat-245 (rows 6 and 8 of Р3): the session proved the password through POST /auth/reauth.
const freshPassword = (): SessionAuthState => ({
    v: 1,
    amr: ['pwd'],
    aal: 1,
    authenticatedAt: new Date().toISOString(),
    verified: { pwd: new Date().toISOString() },
})
const PASSWORD = 'current-password-123'
const CODE = '123456' as OtpCode

describeIf(hasPg)('sign-in methods and sessions in the audit log', async () => {
    const { db, pool } = await import('#database/db.js')
    const { sessionCheckPool } = await import('#database/session-check-db.js')
    const schema = await import('#database/schema.js')
    const { auditEvents, users, passwordResetTokens, smsAuthChallenges } = schema
    const { emailLinkVerifications } = schema
    const { emailLinkVerificationRepository } =
        await import('#app/shared/auth/email-link-verification-repository.js')
    const { auditService } = await import('#app/shared/audit/audit-service.js')
    const { authService } = await import('#app/features/auth/auth-service.js')
    const { sessionListService } = await import('#app/features/account/session-list-service.js')
    const { passwordResetService } = await import('#app/features/auth/password-reset-service.js')
    const { emailVerificationService } =
        await import('#app/features/auth/email-verification-service.js')
    const { hashOtpVerificationCode } = await import('#app/shared/auth/otp-verification-hash.js')
    const { authConfig: readonlyAuthConfig } = await import('#config/auth.js')
    const { hashPassword } = await import('metautil')
    const authConfig = readonlyAuthConfig as {
        -readonly [K in keyof typeof readonlyAuthConfig]: (typeof readonlyAuthConfig)[K]
    }
    const savedAuthConfig = {
        phonePasswordLogin: authConfig.phonePasswordLogin,
        phoneSms: authConfig.phoneSms,
        otpHmacKey: authConfig.otpHmacKey,
    }

    const now = Date.now()
    const createdUserIds: UserId[] = []
    let counter = 0
    let passwordHash = ''

    const address = (label: string, domain = 'gmail.com'): NormalizedEmail => {
        counter += 1
        return `audit-${label}-${String(counter)}-${String(now)}@${domain}` as NormalizedEmail
    }
    const nextPhone = (): string => {
        counter += 1
        return `+1558${String(now % 100_000).padStart(5, '0')}${String(counter).padStart(2, '0')}`
    }

    const insertUser = async (options: {
        email?: NormalizedEmail | null
        verified?: boolean
        phone?: string | null
        password?: boolean
    }) => {
        if (passwordHash === '') passwordHash = await hashPassword(PASSWORD)
        const [row] = await db
            .insert(users)
            .values({
                name: `audit-${String(counter)}`,
                email: options.email ?? null,
                emailVerifiedAt: options.verified === true ? new Date() : null,
                phone: options.phone ?? null,
                password: options.password === false ? null : passwordHash,
            })
            .returning()
        if (row === undefined) throw new Error('user not inserted')
        createdUserIds.push(row.id)
        return row
    }
    const userRow = async (id: UserId) => {
        const [row] = await db.select().from(users).where(eq(users.id, id))
        if (row === undefined) throw new Error('user gone')
        return row
    }
    const eventsOf = (userId: UserId) =>
        db
            .select()
            .from(auditEvents)
            .where(eq(auditEvents.targetUserId, userId))
            .orderBy(asc(auditEvents.id))
    const failAudit = () =>
        vi.spyOn(auditService, 'record').mockRejectedValueOnce(new Error('audit insert failed'))

    const insertResetLink = async (userId: UserId, targetEmail: NormalizedEmail | null) => {
        const raw = `reset-${randomUUID()}`
        const [row] = await db
            .insert(passwordResetTokens)
            .values({
                userId,
                targetEmail,
                tokenHash: sha256(raw),
                expiresAt: new Date(Date.now() + 60 * 60_000),
            })
            .returning()
        if (row === undefined) throw new Error('reset link not inserted')
        return { raw, row }
    }
    const resetLinkUsedAt = async (id: OneTimeTokenRowId) => {
        const [row] = await db
            .select({ usedAt: passwordResetTokens.usedAt })
            .from(passwordResetTokens)
            .where(eq(passwordResetTokens.id, id))
        return row?.usedAt ?? null
    }

    const request = () => ({ requestId: randomUUID(), logger: { info: vi.fn() } })

    beforeEach(() => {
        mail.sent.length = 0
        authConfig.phonePasswordLogin = true
        authConfig.phoneSms = true
        authConfig.otpHmacKey = 'sign-in-audit-otp-key-0123456789abcdef'
    })

    afterEach(() => {
        vi.unstubAllGlobals()
        vi.restoreAllMocks()
    })

    afterAll(async () => {
        Object.assign(authConfig, savedAuthConfig)
        for (const id of createdUserIds) {
            await db.delete(auditEvents).where(eq(auditEvents.targetUserId, id))
            await db.delete(users).where(eq(users.id, id))
        }
        await sessionCheckPool.end()
        await pool.end()
    })

    // ─── mass revocation of sessions ─────────────────────────────────────────────────────────

    const logoutAll = (
        user: { id: UserId; sessionToken: SessionToken },
        actor = testAdminActor(user.id),
    ) =>
        authService.logoutAll(
            {
                getUserId: () => String(user.id),
                getPresentedUserToken: () => user.sessionToken,
                logoutAll: () => Promise.resolve({ deleted: 0, complete: true }),
                // A second-step sign-in is not exercised here.
                getMfaTicketCookie: () => undefined,
                getMfaBindCookie: () => undefined,
                setMfaTicketCookie: () => undefined,
                planLogin: () => {
                    throw new Error('not used')
                },
                prepareLogin: () => Promise.resolve('conflict' as const),
                activateLogin: () => Promise.resolve('gone' as const),
            } as never,
            { sessionInfo: { id: 's', data: { csrfToken: 'c'.repeat(43) } } } as never,
            actor,
        )

    describe('logout everywhere', () => {
        it('writes one auth.sessions.revoked_all by the user', async () => {
            const user = await insertUser({
                email: address('logout-all'),
                verified: true,
            })
            const actor = testAdminActor(user.id)

            expect((await logoutAll(user, actor)).isOk()).toBe(true)

            const events = await eventsOf(user.id)
            expect(events).toHaveLength(1)
            expect(events[0]).toMatchObject({
                action: 'auth.sessions.revoked_all',
                actorKind: 'user',
                actorUserId: user.id,
                // The role of the locked row, not the one the actor was built with.
                actorRole: 'user',
                targetType: 'user',
                targetId: String(user.id),
                requestId: actor.requestId,
                changes: null,
                metadata: null,
            })
            expect(auditLogLines(actor.logger)).toHaveLength(1)
        })

        it('a failed insert keeps the previous token and the reset links', async () => {
            const email = address('logout-all-fail')
            const user = await insertUser({ email, verified: true })
            const link = await insertResetLink(user.id, email)
            const actor = testAdminActor(user.id)
            failAudit()

            await expect(logoutAll(user, actor)).rejects.toThrow('audit insert failed')

            expect((await userRow(user.id)).sessionToken).toBe(user.sessionToken)
            expect(await resetLinkUsedAt(link.row.id)).toBeNull()
            expect(await eventsOf(user.id)).toEqual([])
            expect(auditLogLines(actor.logger)).toEqual([])
        })

        it('a revoked session writes nothing', async () => {
            const user = await insertUser({
                email: address('logout-all-stale'),
                verified: true,
            })

            const result = await logoutAll({ ...user, sessionToken: 'stale' as SessionToken })

            expect(result.isErr()).toBe(true)
            expect(await eventsOf(user.id)).toEqual([])
        })
    })

    describe('end the other sessions', () => {
        const revokeOthers = (
            user: { id: UserId; sessionToken: SessionToken },
            actor = testAdminActor(),
        ) =>
            sessionListService.revokeOthers({
                userId: user.id,
                presentedSessionToken: user.sessionToken,
                requestingSessionId: 'sid',
                sessionStored: sessionStillStored,
                actor,
            })

        it('writes one auth.sessions.revoked_others by the user', async () => {
            const user = await insertUser({
                email: address('others'),
                verified: true,
            })
            const actor = testAdminActor(user.id)

            expect((await revokeOthers(user, actor)).isOk()).toBe(true)

            const events = await eventsOf(user.id)
            expect(
                events.map((event) => [event.action, event.actorKind, event.actorUserId]),
            ).toEqual([['auth.sessions.revoked_others', 'user', user.id]])
        })

        it('a failed insert keeps the previous token', async () => {
            const user = await insertUser({
                email: address('others-fail'),
                verified: true,
            })
            failAudit()

            await expect(revokeOthers(user)).rejects.toThrow('audit insert failed')

            expect((await userRow(user.id)).sessionToken).toBe(user.sessionToken)
            expect(await eventsOf(user.id)).toEqual([])
        })
    })

    describe('change password', () => {
        const change = (
            user: { id: UserId; sessionToken: SessionToken },
            actor = testAdminActor(),
        ) =>
            authService.changePassword(
                user.id,
                { newPassword: 'another-password-456' },
                user.sessionToken,
                sessionStillStored,
                undefined,
                actor,
                freshPassword(),
            )

        it('writes one auth.password.changed', async () => {
            const user = await insertUser({
                email: address('change'),
                verified: true,
            })
            const actor = testAdminActor(user.id)

            expect((await change(user, actor)).isOk()).toBe(true)

            const events = await eventsOf(user.id)
            expect(events).toHaveLength(1)
            expect(events[0]).toMatchObject({
                action: 'auth.password.changed',
                actorKind: 'user',
                actorUserId: user.id,
                // The proof that allowed the change.
                metadata: { sessionsRevoked: 'others', proof: 'password' },
            })
            expect(JSON.stringify(events[0]?.metadata)).not.toContain('another-password')
        })

        it('a failed insert keeps the old password and token', async () => {
            const user = await insertUser({
                email: address('change-fail'),
                verified: true,
            })
            failAudit()

            await expect(change(user)).rejects.toThrow('audit insert failed')

            const after = await userRow(user.id)
            expect(after.password).toBe(user.password)
            expect(after.sessionToken).toBe(user.sessionToken)
            expect(await eventsOf(user.id)).toEqual([])
        })
    })

    // ─── password reset ──────────────────────────────────────────────────────────────────────

    describe('password reset by a mailed link', () => {
        const reset = (raw: string, req = request()) =>
            passwordResetService.resetPassword(
                raw,
                'owner-secret-1',
                'owner-secret-1',
                { ipAddress: '127.0.0.1' },
                {
                    kind: 'proof_holder',
                    userId: null,
                    role: null,
                    requestId: req.requestId,
                    proof: 'email_link',
                    source: null,
                    logger: req.logger,
                },
            )

        it('a verified account: one auth.password.reset by the link holder, no claim', async () => {
            const email = address('reset-verified')
            const user = await insertUser({ email, verified: true })
            const { raw } = await insertResetLink(user.id, email)

            expect((await reset(raw)).isOk()).toBe(true)

            const events = await eventsOf(user.id)
            expect(events).toHaveLength(1)
            expect(events[0]).toMatchObject({
                action: 'auth.password.reset',
                actorKind: 'proof_holder',
                actorUserId: null,
                actorRole: null,
                metadata: { proof: 'email_link', claimed: false },
            })
        })

        it('an unverified account: the reset and the claim, one stamp', async () => {
            const email = address('reset-claim')
            const user = await insertUser({ email, phone: nextPhone() })
            const { raw } = await insertResetLink(user.id, email)
            const req = request()

            expect((await reset(raw, req)).isOk()).toBe(true)

            const events = await eventsOf(user.id)
            expect(events.map((event) => event.action)).toEqual([
                'auth.password.reset',
                'auth.account.claimed',
            ])
            const [resetEvent, claimed] = events
            expect(resetEvent?.metadata).toEqual({ proof: 'email_link', claimed: true })
            // OAuth links of a claimed account: oauth-audit.pg.test.ts (the `oauth` module).
            expect(claimed).toMatchObject({
                actorKind: 'proof_holder',
                actorUserId: null,
                metadata: {
                    proof: 'email_link',
                    passwordCleared: true,
                    phoneRemoved: true,
                    oauthRemoved: [],
                    pushSubscriptionsRemoved: 0,
                    mfaRemoved: false,
                },
            })
            expect(resetEvent?.requestId).toBe(req.requestId)
            expect(claimed?.requestId).toBe(req.requestId)
            expect(claimed?.occurredAt).toEqual(resetEvent?.occurredAt)
            expect(auditLogLines(req.logger)).toHaveLength(2)
            // No address or phone in the log.
            expect(JSON.stringify(events.map((event) => event.metadata))).not.toContain('@')
        })

        it('a failed insert keeps the link usable and the password as it was', async () => {
            const email = address('reset-fail')
            const user = await insertUser({ email, verified: true })
            const link = await insertResetLink(user.id, email)
            failAudit()

            await expect(reset(link.raw)).rejects.toThrow('audit insert failed')

            expect(await resetLinkUsedAt(link.row.id)).toBeNull()
            expect((await userRow(user.id)).password).toBe(user.password)
            expect(await eventsOf(user.id)).toEqual([])
        })
    })

    describe('password reset by an SMS code', () => {
        const arrange = async () => {
            const phone = nextPhone()
            const user = await insertUser({ phone })
            const [challenge] = await db
                .insert(smsAuthChallenges)
                .values({
                    flow: 'reset_phone',
                    phone,
                    metadata: { userId: String(user.id) },
                    codeHash: hashOtpVerificationCode(CODE),
                    resendAvailableAt: new Date(),
                    expiresAt: new Date(Date.now() + 10 * 60_000),
                })
                .returning()
            if (challenge === undefined) throw new Error('challenge not inserted')
            return { user, challenge }
        }
        const complete = (challengeId: string) =>
            passwordResetService.completePhonePasswordReset(
                challengeId,
                CODE,
                'new-password-123',
                'new-password-123',
                { ipAddress: '203.0.113.1' },
                {
                    kind: 'proof_holder',
                    userId: null,
                    role: null,
                    requestId: randomUUID(),
                    proof: 'sms_code',
                    source: null,
                    logger: { info: vi.fn() },
                },
            )

        it('writes one auth.password.reset with the SMS code as proof', async () => {
            const { user, challenge } = await arrange()

            expect((await complete(challenge.id)).isOk()).toBe(true)

            const events = await eventsOf(user.id)
            expect(events).toHaveLength(1)
            expect(events[0]).toMatchObject({
                action: 'auth.password.reset',
                actorKind: 'proof_holder',
                actorUserId: null,
                metadata: { proof: 'sms_code', claimed: false },
            })
        })

        it('a failed insert leaves the challenge unconfirmed and the password as it was', async () => {
            const { user, challenge } = await arrange()
            failAudit()

            await expect(complete(challenge.id)).rejects.toThrow('audit insert failed')

            const [row] = await db
                .select({ confirmedAt: smsAuthChallenges.confirmedAt })
                .from(smsAuthChallenges)
                .where(eq(smsAuthChallenges.id, challenge.id))
            expect(row?.confirmedAt).toBeNull()
            expect((await userRow(user.id)).password).toBe(user.password)
            expect(await eventsOf(user.id)).toEqual([])
        })
    })

    // ─── e-mail link and unlink ──────────────────────────────────────────────────────────────

    describe('an e-mail address linked from a session of the account', () => {
        const arrange = async () => {
            const user = await insertUser({ email: null, phone: nextPhone() })
            const raw = `link-${randomUUID()}`
            await emailLinkVerificationRepository.create({
                userId: user.id,
                targetEmail: address('linked'),
                tokenHash: sha256(raw),
                expiresAt: new Date(Date.now() + 60_000),
            })
            return { user, raw }
        }
        const open = (
            user: { id: UserId; sessionToken: SessionToken },
            raw: string,
            req = request(),
        ) =>
            emailVerificationService.verifyEmail(
                raw,
                { ipAddress: '127.0.0.1' },
                { userId: user.id, presentedSessionToken: user.sessionToken },
                req,
            )

        it('writes one auth.email.linked by the owner of the session, with the link as proof', async () => {
            const { user, raw } = await arrange()
            const req = request()

            expect((await open(user, raw, req)).isOk()).toBe(true)

            const events = await eventsOf(user.id)
            expect(events).toHaveLength(1)
            expect(events[0]).toMatchObject({
                action: 'auth.email.linked',
                actorKind: 'user',
                actorUserId: user.id,
                requestId: req.requestId,
                metadata: { method: 'email', proof: 'email_link' },
            })
            expect(auditLogLines(req.logger)).toHaveLength(1)
        })

        it('a failed insert keeps the link usable and the account without an address', async () => {
            const { user, raw } = await arrange()
            failAudit()

            await expect(open(user, raw)).rejects.toThrow('audit insert failed')

            expect((await userRow(user.id)).email).toBeNull()
            const [pending] = await db
                .select({ usedAt: emailLinkVerifications.usedAt })
                .from(emailLinkVerifications)
                .where(eq(emailLinkVerifications.tokenHash, sha256(raw)))
            expect(pending?.usedAt).toBeNull()
            expect(await eventsOf(user.id)).toEqual([])
        })
    })
})
