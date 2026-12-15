import { createHash, randomUUID } from 'node:crypto'
import type { NormalizedEmail } from '#app/shared/domain/email.js'
import type { TokenHash } from '#app/shared/domain/secrets.js'
import type { SessionToken } from '#app/shared/domain/secrets.js'
import type { OAuthAccountId } from '#app/shared/domain/ids.js'

import { Result } from 'better-result'
import { asc, eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { SessionAuthState } from 'shared/mfa'
import { hasPg } from '../../../test-support/pg-test-db.js'
import { describeIf } from '../../../test-support/describe-if.js'
import { auditLogLines, testAdminActor, testRequest } from '../../../test-support/audit-actor.js'
import { createFactories } from '../../../test-support/factories/index.js'
import type { UserId } from '#app/shared/domain/ids.js'

// The OAuth part of sign-in-audit.pg.test.ts (the `oauth` module): a link proved by the provider
// or by mail, the removal of a link, and the claim that takes the links away. feat-235 on a real
// PostgreSQL: every change of the ways into an account writes exactly its events, with the right kind of actor
// and proof, in the transaction of the change; a failed insert rolls the change back and leaves
// the one-time proof usable. Providers, mail, push and Redis are stubbed as in
// oauth-pre-hijack.pg.test.ts.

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
            isConfigured: () => true,
            configurationError: () => null,
            send: (message: { to: string; text: string }) => {
                mail.sent.push({ to: message.to, text: message.text })
                return Promise.resolve(R.ok({ id: 'mail' }))
            },
        },
    }
})
// The mails are queue jobs, run by drainInlineQueue() once the service committed.
vi.mock('#app/queue/queue-service.js', async () =>
    (await import('../../../test-support/inline-queue.js')).inlineQueueModule({ defer: true }),
)
const { drainInlineQueue, resetInlineQueue } = await import('../../../test-support/inline-queue.js')
vi.mock('#config/oauth.js', () => ({
    default: {
        google: { clientId: 'g', clientSecret: 'g', redirectUri: 'https://app.test/g' },
        facebook: { clientId: 'f', clientSecret: 'f', redirectUri: 'https://app.test/f' },
        github: { clientId: 'h', clientSecret: 'h', redirectUri: 'https://app.test/h' },
        gitlab: { clientId: 'l', clientSecret: 'l', redirectUri: 'https://app.test/l' },
        frontendSuccessUrl: '/?oauth=success',
        frontendErrorUrl: '/?error=oauth_failed',
        frontendLinkPendingUrl: '/?oauth=link_pending',
    },
}))
vi.mock('arctic', () => {
    const tokens = { accessToken: () => 'provider-access-token' }
    class Client {
        validateAuthorizationCode = () => Promise.resolve(tokens)
        createAuthorizationURL = () => new URL('https://provider.test/authorize')
    }
    return {
        Google: Client,
        Facebook: Client,
        GitHub: Client,
        GitLab: Client,
        generateState: () => 'state',
        generateCodeVerifier: () => 'verifier',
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

describeIf(hasPg)('OAuth sign-in methods in the audit log', async () => {
    const { db, pool } = await import('#database/db.js')
    const factories = createFactories(import.meta.url)
    const { sessionCheckPool } = await import('#database/session-check-db.js')
    const schema = await import('#database/schema.js')
    const { auditEvents, users, passwordResetTokens } = schema
    const { oauthAccounts, oauthLinkVerifications } = await import('#database/modules/oauth.js')
    const { oauthAccountRepository } =
        await import('#app/features/oauth/oauth-account-repository.js')
    const { auditService } = await import('#app/shared/audit/audit-service.js')
    const { passwordResetService } = await import('#app/features/auth/password-reset-service.js')
    const { oauthService } = await import('#app/features/oauth/oauth-service.js')
    const { signInMethodsService } = await import('#app/features/oauth/sign-in-methods-service.js')
    const { authConfig: readonlyAuthConfig } = await import('#config/auth.js')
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

    const address = (label: string, domain = 'gmail.com'): NormalizedEmail => {
        counter += 1
        return `audit-${label}-${String(counter)}-${String(now)}@${domain}` as NormalizedEmail
    }

    const insertUser = async (options: {
        email?: NormalizedEmail | null
        verified?: boolean
        phone?: string | null
        password?: boolean
    }) => {
        const row = await factories.makeUser(db, {
            email: options.email ?? null,
            emailVerifiedAt: options.verified === true ? new Date() : null,
            phone: options.phone ?? null,
            ...(options.password === false ? { password: null } : {}),
        })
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
    const linksOf = (userId: UserId) =>
        db.select().from(oauthAccounts).where(eq(oauthAccounts.userId, userId))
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

    const request = () => ({ requestId: randomUUID(), logger: { info: vi.fn() } })

    const provider = (profile: { id: string; email: NormalizedEmail }): void => {
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string) => {
                const body = url.startsWith('https://www.googleapis.com/')
                    ? {
                          id: profile.id,
                          email: profile.email,
                          name: 'G',
                          verified_email: true,
                      }
                    : {
                          id: profile.id,
                          email: profile.email,
                          name: 'Facebook Person',
                      }
                return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) })
            }),
        )
    }
    const fakeAuth = () => ({
        getUserId: () => null,
        getPresentedUserToken: () => undefined,
        check: () => false,
        login: (userId: string | undefined, token: string | undefined) =>
            Promise.resolve(
                userId === undefined || token === undefined
                    ? null
                    : {
                          publicId: 'p'.repeat(22),
                          ip: '',
                          userAgent: '',
                          method: 'oauth' as const,
                          signedInAt: new Date().toISOString(),
                      },
            ),
        logout: () => Promise.resolve(true),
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
    })
    const mailedToken = async (to: string): Promise<string> => {
        // The mail is a queue job: run what the services enqueued, after their commit.
        await drainInlineQueue()
        const message = [...mail.sent].reverse().find((m) => m.to === to)
        const match = message?.text.match(/token=([\w-]+)/)
        if (match?.[1] === undefined) throw new Error(`no link mailed to ${to}`)
        return decodeURIComponent(match[1])
    }

    beforeEach(() => {
        mail.sent.length = 0
        resetInlineQueue()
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

        it('an unverified account: the reset and the claim with both providers, one stamp', async () => {
            const email = address('reset-claim')
            const user = await insertUser({ email, phone: factories.nextPhone() })
            for (const name of ['github', 'facebook'] as const) {
                await oauthAccountRepository.create({
                    userId: user.id,
                    provider: name,
                    providerUserId: `${name}-${String(now)}-${String(counter)}`,
                    providerEmail: email,
                })
            }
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
            expect(claimed).toMatchObject({
                actorKind: 'proof_holder',
                actorUserId: null,
                metadata: {
                    proof: 'email_link',
                    passwordCleared: true,
                    phoneRemoved: true,
                    oauthRemoved: ['facebook', 'github'],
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
    })

    // ─── OAuth links ─────────────────────────────────────────────────────────────────────────

    describe('an OAuth link proved by the provider (linkTrusted)', () => {
        const callback = (req = request()) =>
            oauthService.handleCallback(
                'google',
                'code',
                'st',
                'st',
                'cv',
                fakeAuth(),
                'browser',
                req,
            )

        it('a verified account: one auth.oauth.linked by a proof holder', async () => {
            const email = address('trusted')
            const user = await insertUser({ email, verified: true })
            provider({ id: `g-trusted-${String(now)}-${String(counter)}`, email })
            const req = request()

            expect((await callback(req)).isOk()).toBe(true)

            const events = await eventsOf(user.id)
            expect(events).toHaveLength(1)
            expect(events[0]).toMatchObject({
                action: 'auth.oauth.linked',
                actorKind: 'proof_holder',
                actorUserId: null,
                requestId: req.requestId,
                metadata: { method: 'oauth', provider: 'google', proof: 'oauth_provider_email' },
            })
        })

        it('an unverified account: the link and the claim', async () => {
            const email = address('trusted-claim')
            const user = await insertUser({ email })
            provider({ id: `g-claim-${String(now)}-${String(counter)}`, email })

            expect((await callback()).isOk()).toBe(true)

            const events = await eventsOf(user.id)
            expect(events.map((event) => event.action)).toEqual([
                'auth.oauth.linked',
                'auth.account.claimed',
            ])
            expect(events[1]?.metadata).toMatchObject({
                proof: 'oauth_provider_email',
                passwordCleared: true,
            })
        })

        it('a failed insert links nothing and claims nothing', async () => {
            const email = address('trusted-fail')
            const user = await insertUser({ email })
            provider({ id: `g-fail-${String(now)}-${String(counter)}`, email })
            failAudit()

            await expect(callback()).rejects.toThrow('audit insert failed')

            expect(await linksOf(user.id)).toEqual([])
            const after = await userRow(user.id)
            expect(after.emailVerifiedAt).toBeNull()
            expect(after.password).toBe(user.password)
            expect(await eventsOf(user.id)).toEqual([])
        })
    })

    describe('an OAuth link confirmed by mail (confirmLink)', () => {
        const startLink = async (email: NormalizedEmail) => {
            provider({ id: `fb-${String(now)}-${String(counter)}`, email })
            const started = await oauthService.handleCallback(
                'facebook',
                'code',
                'st',
                'st',
                'cv',
                fakeAuth(),
                'owner-browser',
                testRequest(),
            )
            expect(Result.isOk(started)).toBe(true)
            return await mailedToken(email)
        }

        it('writes auth.oauth.linked by the link holder, and the claim of an unverified account', async () => {
            const email = address('mailed')
            const user = await insertUser({ email })
            const token = await startLink(email)
            const req = request()

            const confirmed = await oauthService.confirmLink(
                token,
                fakeAuth(),
                'owner-browser',
                req,
            )

            expect(confirmed.isOk()).toBe(true)
            const events = await eventsOf(user.id)
            expect(events.map((event) => event.action)).toEqual([
                'auth.oauth.linked',
                'auth.account.claimed',
            ])
            expect(events[0]).toMatchObject({
                actorKind: 'proof_holder',
                actorUserId: null,
                requestId: req.requestId,
                metadata: { method: 'oauth', provider: 'facebook', proof: 'oauth_email_link' },
            })
        })

        it('a failed insert keeps the mailed link usable', async () => {
            const email = address('mailed-fail')
            const user = await insertUser({ email, verified: true })
            const token = await startLink(email)
            failAudit()

            await expect(
                oauthService.confirmLink(token, fakeAuth() as never, 'owner-browser', request()),
            ).rejects.toThrow('audit insert failed')

            const [pending] = await db
                .select({ usedAt: oauthLinkVerifications.usedAt })
                .from(oauthLinkVerifications)
                .where(eq(oauthLinkVerifications.tokenHash, sha256(token)))
            expect(pending?.usedAt).toBeNull()
            expect(await linksOf(user.id)).toEqual([])
            expect(await eventsOf(user.id)).toEqual([])
        })
    })

    describe('removing a sign-in method', () => {
        const arrange = async () => {
            const email = address('unlink')
            const user = await insertUser({ email, verified: true })
            const link = await oauthAccountRepository.create({
                userId: user.id,
                provider: 'github',
                providerUserId: `gh-${String(now)}-${String(counter)}`,
                providerEmail: email,
            })
            return { user, link }
        }
        const unlink = (
            user: { id: UserId; sessionToken: SessionToken },
            linkId: OAuthAccountId,
            actor = testAdminActor(user.id),
        ) =>
            signInMethodsService.unlink(user.id, {
                linkId,
                presentedSessionToken: user.sessionToken,
                sessionAuth: freshPassword(),
                sessionStored: sessionStillStored,
                actor,
            })

        it('writes one auth.sign_in_method.unlinked by the user', async () => {
            const { user, link } = await arrange()

            expect((await unlink(user, link.id)).isOk()).toBe(true)

            const events = await eventsOf(user.id)
            expect(events).toHaveLength(1)
            expect(events[0]).toMatchObject({
                action: 'auth.sign_in_method.unlinked',
                actorKind: 'user',
                actorUserId: user.id,
                metadata: { method: 'oauth', provider: 'github', proof: 'password' },
            })
        })

        it('a failed insert keeps the link', async () => {
            const { user, link } = await arrange()
            failAudit()

            await expect(unlink(user, link.id)).rejects.toThrow('audit insert failed')

            expect((await linksOf(user.id)).map((row) => row.id)).toEqual([link.id])
            expect(await eventsOf(user.id)).toEqual([])
        })
    })
})
