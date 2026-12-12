import type { AuthUser } from 'shared'
import { toIsoDateTime, toIsoDateTimeOrNull } from 'shared/brand'
import type { UserRow } from '#app/shared/user/user-repository.js'
import { toEntityId } from '#app/shared/domain/ids.js'

/** The account as a sign-in, a registration or a contact change answers it (`AuthUserSchema`). */
export type SerializedUser = Required<AuthUser>

export const userTransformer = {
    /**
     * An allow-list: every field the answer carries is named here, so a column added to `users`
     * reaches the client only when it is added here and to the schema (`Required` makes the
     * compiler ask for each declared field). Never listed: `password`, `sessionToken` (the user's
     * Redis session namespace, part of the signed cookie) and `webauthnUserHandle` (told to the
     * authenticator only).
     */
    serialize(user: UserRow): SerializedUser {
        return {
            id: toEntityId(user.id),
            name: user.name,
            email: user.email,
            phone: user.phone,
            emailVerified: user.emailVerifiedAt !== null,
            emailVerifiedAt: toIsoDateTimeOrNull(user.emailVerifiedAt),
            avatar: user.avatar,
            role: user.role,
            createdAt: toIsoDateTime(user.createdAt),
            updatedAt: toIsoDateTime(user.updatedAt),
        }
    },

    serializeArray(usersData: UserRow[]): SerializedUser[] {
        return usersData.map((u) => userTransformer.serialize(u))
    },
}
