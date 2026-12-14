import { ErrorReason } from 'shared/errors'
import { Result } from 'better-result'
import { toIsoDateTime, type EntityId, type IsoDateTime, type UnixMs } from 'shared/brand'
import type { SessionToken } from '#app/shared/domain/secrets.js'

import { oauthAccountRepository } from '#app/features/oauth/oauth-account-repository.js'
import { userRepository } from '#app/shared/user/user-repository.js'
import { withTransaction } from '#database/transaction.js'
import type { OAuthAccountRow } from '#app/features/oauth/oauth-account-repository.js'
import { withProof, withRole } from '#app/shared/audit/audit-actor.js'
import { mailSafeDisplayName } from '#app/shared/notifications/email-templates.js'
import { asNotificationProvider } from '#app/shared/auth/notification-provider.js'
import { userNotificationService } from '#app/features/notifications/index.js'
import { conflict, notFound, sessionRevoked, type AppResult } from '#app/shared/errors/errors.js'
import type { SessionAuthState } from 'shared/mfa'
import { loadMfaAccount } from '#app/shared/auth/mfa/mfa-account.js'
import { requireProof } from '#app/shared/auth/mfa/require-proof.js'
import { signInCapability } from '#app/shared/auth/sign-in-capability.js'
import logger from '#vendor/utils/logger.js'
import type { UserAuditActor } from '#app/shared/audit/audit-actor.js'
import { auditService, type RecordedAuditEvent } from '#app/shared/audit/audit-service.js'
import { type OAuthAccountId, type UserId, toEntityId } from '#app/shared/domain/ids.js'

// An identity of an OAuth provider linked to an
// account signs in to it whatever happens to the password, and the owner could neither see the
// links nor remove one. Here: the list, and the removal of a link.
//
// Removing a link is a change of the ways into the account, so it asks who is asking again
// through the proof matrix: a fresh password (POST /auth/reauth) without
// MFA, a fresh second factor with it, a recent OAuth sign-in of an account without a password.
// And it never removes the last way in (signInCapability, under the user's row lock).

export const LAST_SIGN_IN_METHOD = ErrorReason.mfa.lastSignInMethod

export interface SignInMethod {
    id: EntityId
    provider: string
    name: string | null
    linkedAt: IsoDateTime
}

const hasPassword = (user: { password: string | null }): boolean =>
    user.password !== null && user.password !== ''

const serialize = (link: OAuthAccountRow): SignInMethod => ({
    id: toEntityId(link.id),
    provider: link.provider,
    // Outside data: shown only when it cannot pass for a link or an address.
    name: link.providerName === null ? null : mailSafeDisplayName(link.providerName),
    linkedAt: toIsoDateTime(link.createdAt),
})

export interface UnlinkRequest {
    linkId: OAuthAccountId
    /** `Auth.getPresentedUserToken()`: refused once the session was revoked meanwhile. */
    presentedSessionToken: SessionToken | undefined
    /** How the session was authenticated. */
    sessionAuth: SessionAuthState | undefined
    /** Asked right before the link is removed: a logout in another tab ends the request. */
    sessionStored: () => Promise<boolean>
    now?: UnixMs
    /** Who removes it: the signed-in user of the request. */
    actor: UserAuditActor
}

export const signInMethodsService = {
    async list(
        userId: UserId,
    ): Promise<AppResult<{ hasPassword: boolean; methods: SignInMethod[] }>> {
        const user = await userRepository.findById(userId)
        if (user === undefined) return Result.err(notFound('User', 'User not found'))
        const links = await oauthAccountRepository.findByUserId(userId)
        return Result.ok({
            hasPassword: hasPassword(user),
            methods: links
                .slice()
                .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
                .map(serialize),
        })
    },

    async unlink(userId: UserId, request: UnlinkRequest): Promise<AppResult<{ provider: string }>> {
        const user = await userRepository.findById(userId)
        if (user === undefined) return Result.err(notFound('User', 'User not found'))
        if (
            request.presentedSessionToken === undefined ||
            user.sessionToken !== request.presentedSessionToken
        ) {
            return Result.err(sessionRevoked())
        }

        const proof = requireProof({
            action: 'oauth.unlink',
            account: await loadMfaAccount(user),
            auth: request.sessionAuth,
            ...(request.now !== undefined ? { now: request.now } : {}),
        })
        if (Result.isError(proof)) return Result.err(proof.error)

        if (!(await request.sessionStored())) return Result.err(sessionRevoked())

        // Under the user's row lock: two removals at once must not both see "one more is left",
        // and a password change or a claim running meanwhile is seen.
        const { actor } = request
        const removed = await withTransaction(
            async (tx): Promise<AppResult<{ provider: string; events: RecordedAuditEvent[] }>> => {
                const locked = await userRepository.lockById(userId, tx)
                if (locked === undefined) return Result.err(notFound('User', 'User not found'))
                if (locked.sessionToken !== request.presentedSessionToken) {
                    return Result.err(sessionRevoked())
                }
                const links = await oauthAccountRepository.findByUserId(userId, tx)
                // A link of another account is "not found", like one that does not exist.
                const link = links.find((candidate) => candidate.id === request.linkId)
                if (link === undefined) {
                    return Result.err(notFound('SignInMethod', 'Sign-in method not found'))
                }
                const after = await signInCapability(locked, tx, { removeLinks: 1 })
                if (!after.canSignIn) {
                    return Result.err(
                        conflict(
                            'Set a password before removing your last sign-in method',
                            LAST_SIGN_IN_METHOD,
                        ),
                    )
                }
                const deleted = await oauthAccountRepository.deleteForUser(userId, link.id, tx)
                if (!deleted) {
                    return Result.err(notFound('SignInMethod', 'Sign-in method not found'))
                }
                // Committed with the removal.
                const stamp = await auditService.stamp(tx)
                const proven = withProof(actor, proof.value)
                const events = await auditService.record(tx, stamp, withRole(proven, locked.role), [
                    {
                        action: 'auth.sign_in_method.unlinked',
                        targetId: String(userId),
                        targetUserId: userId,
                        input: { method: 'oauth', provider: link.provider },
                    },
                ])
                return Result.ok({ provider: link.provider, events })
            },
        )
        if (Result.isError(removed)) return Result.err(removed.error)
        auditService.logCommitted(actor.logger, removed.value.events)

        logger.info(
            { userId: String(userId), provider: removed.value.provider },
            'sign-in method unlinked',
        )
        const provider = asNotificationProvider(removed.value.provider)
        if (provider !== null) {
            userNotificationService.security(userId, 'sign_in_method_removed', { provider })
        }
        return Result.ok({ provider: removed.value.provider })
    },
}
