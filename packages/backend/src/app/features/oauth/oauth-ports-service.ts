import { normalizeEmail } from '#app/shared/domain/email.js'
import type { UserId } from '#app/shared/domain/ids.js'
import type { ModulePorts } from '#app/ports/types.js'
import { oauthAccountRepository } from '#app/features/oauth/oauth-account-repository.js'
import { oauthLinkVerificationRepository } from '#app/features/oauth/oauth-link-verification-repository.js'
import { proofHolderOf } from '#app/shared/audit/audit-actor.js'
import { auditService } from '#app/shared/audit/audit-service.js'
import { isUniqueViolation } from '#database/db-errors.js'
import logger from '#vendor/utils/logger.js'

// What OAuth adds to the base (app/ports): its links are ways into an account, a claim removes
// them with their pending link verifications, and a sign-in that decided a link writes it on its
// MFA second step.

const linkedProviders = async (userId: UserId): Promise<string[]> => {
    const links = await oauthAccountRepository.findByUserId(userId)
    return [...new Set(links.map((link) => link.provider))].sort()
}

export const oauthPorts: ModulePorts = {
    claimCleanup: async (userId, tx) => ({
        oauthRemoved: await oauthAccountRepository.deleteByUserId(userId, tx),
    }),
    tokenRepositories: () => [oauthLinkVerificationRepository],
    signInMethods: {
        count: async (userId, executor) =>
            (await oauthAccountRepository.findByUserId(userId, executor)).length,
        providers: linkedProviders,
        /**
         * An identity linked to another account meanwhile is left out (savepoint): the sign-in
         * goes on.
         */
        async completePendingLink(tx, userId, link, request) {
            const { proof, ...identity } = link
            try {
                await tx.transaction(async (savepoint) => {
                    await oauthAccountRepository.create(
                        {
                            userId,
                            ...identity,
                            // The ticket keeps the address as text (JSON in Redis).
                            providerEmail:
                                identity.providerEmail === null
                                    ? null
                                    : normalizeEmail(identity.providerEmail),
                        },
                        savepoint,
                    )
                })
            } catch (err) {
                if (!isUniqueViolation(err)) throw err
                logger.warn(
                    { provider: identity.provider },
                    'Pending OAuth link taken meanwhile; skipped',
                )
                return []
            }
            const stamp = await auditService.stamp(tx)
            return auditService.record(tx, stamp, proofHolderOf(proof, request), [
                {
                    action: 'auth.oauth.linked',
                    targetId: String(userId),
                    targetUserId: userId,
                    input: { provider: identity.provider },
                },
            ])
        },
    },
}
