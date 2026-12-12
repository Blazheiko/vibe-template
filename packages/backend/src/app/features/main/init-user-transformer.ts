import type { InitResponse, Profile } from 'shared'
import { toIsoDateTime, toIsoDateTimeOrNull } from 'shared/brand'
import type { UserRow } from '#app/shared/user/user-repository.js'
import { toEntityId } from '#app/shared/domain/ids.js'

/** The `user` of GET /main/init, as `InitResponseSchema` declares it. */
export type InitUser = NonNullable<Extract<InitResponse, { status: 'ok' }>['user']>

export const initUserTransformer = {
    /**
     * An allow-list: every field the answer carries is named here, so a column added to `users`
     * reaches main/init only when it is added here and to `InitResponseSchema` (`Required` makes
     * the compiler ask for each declared field). The name, the preferences and the revision come
     * from the profile read: they are one committed state.
     */
    serialize(user: UserRow, profile: Profile): Required<InitUser> {
        return {
            id: toEntityId(user.id),
            name: profile.name,
            // A phone-only account has no email; init answers it as an empty string.
            email: user.email ?? '',
            phone: user.phone,
            emailVerified: user.emailVerifiedAt !== null,
            emailVerifiedAt: toIsoDateTimeOrNull(user.emailVerifiedAt),
            avatar: user.avatar,
            role: user.role,
            createdAt: toIsoDateTime(user.createdAt),
            updatedAt: toIsoDateTime(user.updatedAt),
            preferences: profile.preferences,
            revision: profile.revision,
        }
    },
}
