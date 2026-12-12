import { db } from '#database/db.js'
import { oauthLinkVerifications } from '#database/modules/oauth.js'
import { and, eq, isNull, sql, type InferInsertModel, type InferSelectModel } from 'drizzle-orm'
import type { DbExecutor } from '#database/transaction.js'
import type { ExpiredRowsRepository } from '#app/shared/auth/expired-rows-repository.js'
import { createTokenRepository, type ITokenRepository } from '../../shared/auth/token-repository.js'
import type { UserId } from '#app/shared/domain/ids.js'
import type { OAuthProvider } from 'shared/responses'

export type OAuthLinkVerificationRow = InferSelectModel<typeof oauthLinkVerifications>
export type OAuthLinkVerificationInsert = InferInsertModel<typeof oauthLinkVerifications>

export interface IOAuthLinkVerificationRepository
    extends
        ITokenRepository<OAuthLinkVerificationRow, OAuthLinkVerificationInsert>,
        ExpiredRowsRepository {
    /**
     * Retires the user's pending links of one provider only: a pending GitHub link does not
     * cancel a pending GitLab one.
     */
    invalidatePendingByUserIdAndProvider(
        userId: UserId,
        provider: OAuthProvider,
        executor?: DbExecutor,
    ): Promise<number>
}

const base = createTokenRepository(
    oauthLinkVerifications,
    'Failed to create OAuth link verification',
)

export const oauthLinkVerificationRepository: IOAuthLinkVerificationRepository = {
    ...base,

    async invalidatePendingByUserIdAndProvider(userId, provider, executor = db) {
        const rows = await executor
            .update(oauthLinkVerifications)
            .set({ usedAt: sql`(clock_timestamp() AT TIME ZONE 'UTC')` })
            .where(
                and(
                    eq(oauthLinkVerifications.userId, userId),
                    eq(oauthLinkVerifications.provider, provider),
                    isNull(oauthLinkVerifications.usedAt),
                ),
            )
            .returning({ id: oauthLinkVerifications.id })
        return rows.length
    },
}
