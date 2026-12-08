import type { SessionInfo } from '#vendor/types/types.js'
import { asIsoDateTime } from '#app/domain/wire.js'
import { toIsoDateTime, toIsoDateTimeOrNull, type EntityId, type IsoDateTime } from 'shared/brand'
import { toEntityId, type UserId } from '#app/domain/ids.js'
import { userRepository } from '#app/repositories/index.js'
import { generateWsToken } from '#app/services/auth/generate-ws-token-service.js'
import { getWsUrl } from '#app/services/communication/get-ws-url-service.js'
import diskConfig from '#config/disk.js'
import appConfig from '#config/app.js'
import { Result } from 'better-result'
import { notFound, unauthorized, type AppResult } from '#app/services/shared/errors.js'
import { getSessionCsrfToken } from '#vendor/utils/session/csrf-token.js'
import { accountService } from '#app/features/account/index.js'
import type { ProfilePreferences, Role } from 'shared'

interface StorageConfigPayload {
    cdnUrl: string
    s3Prefix: string
    s3StaticDataPrefix: string
    s3DynamicDataPrefix: string
}

interface InitUserPayload {
    id: EntityId
    name: string
    email: string
    phone: string | null
    emailVerified: boolean
    emailVerifiedAt: IsoDateTime | null
    avatar: string | null
    role: Role
    createdAt: IsoDateTime
    updatedAt: IsoDateTime
    preferences: ProfilePreferences
    revision: string
}

// The app state of the signed-in user: the init answer the client reads first, and the short-lived
// token that opens its WebSocket. The user id is the one the route's group authenticated.
export const mainService = {
    async updateWsToken(
        sessionInfo: SessionInfo | null,
        userId: UserId,
    ): Promise<
        AppResult<{
            wsUrl: string
            wsToken: string
        }>
    > {
        if (sessionInfo === null) {
            return Result.err(unauthorized('Session not found'))
        }

        const wsToken = await generateWsToken(sessionInfo, toEntityId(userId))
        return Result.ok({
            wsUrl: wsToken !== '' ? getWsUrl() : '',
            wsToken,
        })
    },

    async init(
        sessionInfo: SessionInfo | null,
        userId: UserId,
    ): Promise<
        AppResult<{
            csrfToken?: string
            user: InitUserPayload
            /** Set in a recovery session; the client shows only the recovery wizard. */
            recovery?: { expiresAt: IsoDateTime; replaced: boolean }
            wsUrl: string
            /** Null in a recovery session: it opens no WebSocket. */
            wsToken: string | null
            storage: StorageConfigPayload
        }>
    > {
        if (sessionInfo === null) {
            return Result.err(notFound('Session', 'Session not found'))
        }

        const user = await userRepository.findById(userId)
        if (user === undefined) {
            return Result.err(unauthorized('Session expired'))
        }

        const recovery = sessionInfo.data.auth?.recovery
        const [wsToken, profile] = await Promise.all([
            recovery !== undefined
                ? Promise.resolve(null)
                : generateWsToken(sessionInfo, toEntityId(user.id)),
            accountService.getProfile(user.id),
        ])
        // The user may have been deleted between the two reads: the session is gone then.
        if (Result.isError(profile)) {
            return Result.err(unauthorized('Session expired'))
        }

        const csrfToken = getSessionCsrfToken(sessionInfo)
        return Result.ok({
            ...(csrfToken !== undefined ? { csrfToken } : {}),
            user: {
                id: toEntityId(user.id),
                // From the profile read: the name and the revision of one committed state.
                name: profile.value.name,
                email: user.email ?? '',
                phone: user.phone ?? null,
                emailVerified: user.emailVerifiedAt !== null,
                emailVerifiedAt: toIsoDateTimeOrNull(user.emailVerifiedAt),
                avatar: user.avatar ?? null,
                role: user.role,
                createdAt: toIsoDateTime(user.createdAt),
                updatedAt: toIsoDateTime(user.updatedAt),
                preferences: profile.value.preferences,
                revision: profile.value.revision,
            },
            wsUrl: wsToken !== null && wsToken !== '' ? getWsUrl() : '',
            wsToken,
            ...(recovery !== undefined
                ? {
                      recovery: {
                          expiresAt: asIsoDateTime(recovery.expiresAt),
                          replaced: recovery.replacementFactor !== undefined,
                      },
                  }
                : {}),
            storage: {
                cdnUrl: appConfig.cdnUrl,
                s3Prefix: diskConfig.s3Prefix ?? '',
                s3StaticDataPrefix: diskConfig.s3StaticDataPrefix ?? '',
                s3DynamicDataPrefix: diskConfig.s3DynamicDataPrefix ?? '',
            },
        })
    },
}
