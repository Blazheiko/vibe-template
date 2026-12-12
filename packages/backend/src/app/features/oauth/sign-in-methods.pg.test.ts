import { Result } from 'better-result'
import type { NormalizedEmail } from '#app/shared/domain/email.js'
import type { SessionToken } from '#app/shared/domain/secrets.js'
import type { OAuthAccountId } from '#app/shared/domain/ids.js'
import { eq } from 'drizzle-orm'
import { afterAll, expect, it, vi } from 'vitest'
import type { SessionAuthState } from 'shared/mfa'
import type { OAuthProvider } from 'shared/responses'
import { testUserActor } from '../../../test-support/audit-actor.js'

import { hasPg } from '../../../test-support/pg-test-db.js'
import { describeIf } from '../../../test-support/describe-if.js'
import type { UserId } from '#app/shared/domain/ids.js'

// feat-199 (security review 2026-11-12, M-2) against a real PostgreSQL: a link is removed only
// for its own account, and two removals at once never take the last way in. The notices are not
// under test here. The proof is the session's auth state, no password in
// the request.
const silent = vi.hoisted(() => ({
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
}))
vi.mock('#logger', () => ({ default: silent }))
vi.mock('#vendor/utils/logger.js', () => ({ default: silent }))
const security = vi.hoisted(() => vi.fn())
vi.mock('#app/features/notifications/user-notification-service.js', () => ({
    userNotificationService: { security, supportReply: vi.fn() },
}))

describeIf(hasPg)('sign-in methods on PostgreSQL', async () => {
    const { db, pool } = await import('#database/db.js')
    const { users } = await import('#database/schema.js')
    const { hashPassword } = await import('metautil')
    const { oauthAccountRepository } =
        await import('#app/features/oauth/oauth-account-repository.js')
    const { signInMethodsService } = await import('#app/features/oauth/sign-in-methods-service.js')

    const PASSWORD = 'pg-test-password-1'
    const created: UserId[] = []
    afterAll(async () => {
        for (const id of created) await db.delete(users).where(eq(users.id, id))
        await pool.end()
    })

    const insertUser = async (withPassword: boolean) => {
        const [user] = await db
            .insert(users)
            .values({
                name: 'sign-in-methods',
                email: `${crypto.randomUUID()}@example.test` as NormalizedEmail,
                password: withPassword ? await hashPassword(PASSWORD) : null,
            })
            .returning()
        if (user === undefined) throw new Error('user not inserted')
        created.push(user.id)
        return user
    }

    const linkTo = (userId: UserId, provider: OAuthProvider) =>
        oauthAccountRepository.create({
            userId,
            provider,
            providerUserId: `${provider}-${crypto.randomUUID()}`,
            providerEmail: 'someone@example.test' as NormalizedEmail,
            providerName: 'Jane',
            providerAvatar: null,
        })

    /** The session's auth state with these marks, each proven just now. */
    const provenNow = (...methods: ('pwd' | 'oauth')[]): SessionAuthState => ({
        v: 1,
        amr: methods,
        aal: 1,
        authenticatedAt: new Date().toISOString(),
        verified: Object.fromEntries(methods.map((m) => [m, new Date().toISOString()])),
    })

    const request = (
        user: { sessionToken: SessionToken },
        linkId: OAuthAccountId,
        over: Record<string, unknown> = {},
    ) => ({
        linkId,
        presentedSessionToken: user.sessionToken,
        // A recent OAuth sign-in: what an account without a password proves itself with.
        sessionAuth: provenNow('oauth') as SessionAuthState | undefined,
        sessionStored: () => Promise.resolve(true),
        actor: testUserActor(),
        ...over,
    })

    const providersOf = async (userId: UserId): Promise<string[]> =>
        (await oauthAccountRepository.findByUserId(userId)).map((link) => link.provider).sort()

    it('lists only the links of the account that asks', async () => {
        const owner = await insertUser(true)
        const other = await insertUser(true)
        const mine = await linkTo(owner.id, 'github')
        await linkTo(other.id, 'google')

        const result = await signInMethodsService.list(owner.id)

        expect(Result.isOk(result) && result.value).toEqual({
            hasPassword: true,
            methods: [
                {
                    id: String(mine.id),
                    provider: 'github',
                    name: 'Jane',
                    linkedAt: mine.createdAt.toISOString(),
                },
            ],
        })
    })

    it("does not remove another account's link, even with a fresh password", async () => {
        const attacker = await insertUser(true)
        const victim = await insertUser(true)
        await linkTo(attacker.id, 'github')
        const victimsLink = await linkTo(victim.id, 'google')

        const result = await signInMethodsService.unlink(
            attacker.id,
            request(attacker, victimsLink.id, { sessionAuth: provenNow('pwd') }),
        )

        expect(Result.isError(result) && result.error).toMatchObject({ _tag: 'NotFound' })
        expect(await providersOf(victim.id)).toEqual(['google'])
        expect(await providersOf(attacker.id)).toEqual(['github'])
        // The repository refuses it on its own too.
        await db.transaction(async (tx) => {
            expect(
                await oauthAccountRepository.deleteForUser(attacker.id, victimsLink.id, tx),
            ).toBe(false)
        })
        expect(await providersOf(victim.id)).toEqual(['google'])
    })

    it('removes the link after a fresh password; the provider no longer finds the account', async () => {
        const owner = await insertUser(true)
        const link = await linkTo(owner.id, 'github')
        security.mockClear()

        const refused = await signInMethodsService.unlink(
            owner.id,
            request(owner, link.id, { sessionAuth: undefined }),
        )
        expect(Result.isError(refused) && refused.error).toMatchObject({
            _tag: 'Forbidden',
            reason: 'reauth_required',
        })
        expect(await providersOf(owner.id)).toEqual(['github'])

        const result = await signInMethodsService.unlink(
            owner.id,
            request(owner, link.id, { sessionAuth: provenNow('pwd') }),
        )

        expect(Result.isOk(result) && result.value).toEqual({ provider: 'github' })
        expect(await providersOf(owner.id)).toEqual([])
        // What an OAuth callback of that identity would look up.
        expect(
            await oauthAccountRepository.findByProviderAndProviderId('github', link.providerUserId),
        ).toBeUndefined()
        expect(security).toHaveBeenCalledWith(owner.id, 'sign_in_method_removed', {
            provider: 'github',
        })
    })

    it('an account without a password keeps its last link', async () => {
        const owner = await insertUser(false)
        const link = await linkTo(owner.id, 'github')

        const result = await signInMethodsService.unlink(owner.id, request(owner, link.id))

        expect(Result.isError(result) && result.error).toMatchObject({
            _tag: 'Conflict',
            reason: 'last_sign_in_method',
        })
        expect(await providersOf(owner.id)).toEqual(['github'])
    })

    it('two removals at once never take both links of an account without a password', async () => {
        const owner = await insertUser(false)
        const first = await linkTo(owner.id, 'github')
        const second = await linkTo(owner.id, 'google')

        const outcomes = await Promise.all([
            signInMethodsService.unlink(owner.id, request(owner, first.id)),
            signInMethodsService.unlink(owner.id, request(owner, second.id)),
        ])

        expect(outcomes.filter((outcome) => Result.isOk(outcome))).toHaveLength(1)
        const refused = outcomes.find((outcome) => Result.isError(outcome))
        expect(refused !== undefined && Result.isError(refused) && refused.error).toMatchObject({
            _tag: 'Conflict',
            reason: 'last_sign_in_method',
        })
        expect(await providersOf(owner.id)).toHaveLength(1)
    })
})
