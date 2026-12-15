import { Result } from 'better-result'
import { userRepository } from '#app/shared/user/user-repository.js'
import { asCursor } from '#app/shared/domain/wire.js'
import { toIsoDateTime, type EntityId, type IsoDateTime } from 'shared/brand'
import type { CursorPage } from 'shared/responses'
import { UserId, toEntityId } from '#app/shared/domain/ids.js'
import type { AdminUserListFilters } from '#app/shared/user/user-repository.js'
import { badRequest, type AppResult } from '#app/shared/errors/errors.js'
import { decodeCursor, encodeCursor, onePart, takePage } from '#vendor/utils/db/keyset.js'
import { MAX_PAGE_LIMIT } from 'shared/schemas'
import type { Role } from 'shared/access'

export interface AdminUserListItem {
    id: EntityId
    name: string
    email: string
    registeredAt: IsoDateTime
    role: Role
    emailVerified: boolean
}

export interface AdminUserListPage extends CursorPage<AdminUserListItem> {
    /** Every user that matches the filters, on every page. */
    total: number
}

/** The cursor format of the user list: its tag, then the id of the last user of the page. */
const USERS_CURSOR_FORMAT = 'admin-users.v1'

export interface AdminUserListQuery extends Omit<AdminUserListFilters, 'cursor' | 'limit'> {
    /** The `nextCursor` of the previous page. */
    cursor?: string
    limit?: number
}

export const adminUserService = {
    /**
     * One page of users, newest first by id. One row more than the page is read to see whether a
     * next page exists; the cursor names the last user of this page. A cursor this list did not
     * make is a 400 with reason `invalid_cursor`.
     */
    async listUsers(query: AdminUserListQuery): Promise<AppResult<AdminUserListPage>> {
        const { cursor: text, ...filters } = query
        let cursor: UserId | undefined
        if (text !== undefined) {
            const after = decodeCursor(text, USERS_CURSOR_FORMAT, onePart(UserId.parse))
            if (after === null) return Result.err(badRequest('Invalid cursor', 'invalid_cursor'))
            cursor = after
        }
        const limit = Math.min(Math.max(filters.limit ?? 100, 1), MAX_PAGE_LIMIT)
        const result = await userRepository.listAdminUsers({
            ...filters,
            ...(cursor !== undefined && { cursor }),
            limit: limit + 1,
        })
        const page = takePage(result.items, limit, (user) => user.id)
        return Result.ok({
            items: page.items.map((user) => ({
                id: toEntityId(user.id),
                name: user.name,
                email: user.email ?? '',
                registeredAt: toIsoDateTime(user.createdAt),
                role: user.role,
                emailVerified: user.emailVerifiedAt !== null,
            })),
            total: result.total,
            nextCursor:
                page.next === null
                    ? null
                    : asCursor(encodeCursor(USERS_CURSOR_FORMAT, [String(page.next)])),
        })
    },
}
