import { Result } from 'better-result'
import { userOnlineRepository } from '#app/shared/communication/user-online-repository.js'
import { userRepository } from '#app/shared/user/user-repository.js'
import { asCursor } from '#app/shared/domain/wire.js'
import { toIsoDateTime, toIsoDateTimeOrNull, type EntityId, type IsoDateTime } from 'shared/brand'
import type { CursorPage } from 'shared/responses'
import { MAX_PAGE_LIMIT } from 'shared/schemas'
import logger from '#vendor/utils/logger.js'
import { decodeCursor, encodeCursor, onePart, takePage } from '#vendor/utils/db/keyset.js'
import { badRequest, type AppResult } from '#app/shared/errors/errors.js'
import { UserOnlineId, type UserId, toEntityId } from '#app/shared/domain/ids.js'

interface AdminOnlineHistoryFilters {
    userId?: UserId
    dateFrom?: Date
    dateTo?: Date
    /** The `nextCursor` of the previous page. */
    cursor?: string
    limit?: number
}

/** The cursor format of the history: its tag, then the id of the last connection of the page. */
const HISTORY_CURSOR_FORMAT = 'online-history.v1'

export interface AdminOnlineHistoryItem {
    id: EntityId
    userId: EntityId
    name: string
    email: string
    appType: 'web' | 'pwa' | null
    connectedAt: IsoDateTime
    disconnectedAt: IsoDateTime | null
    connectionDurationMs: number | null
    closeCode: number | null
    isFirstConnection: boolean
    isLastConnection: boolean | null
    userAgent: string | null
    ipAddress: string | null
}

export const adminOnlineHistoryService = {
    /**
     * One page of connections, newest first by id, and the count of every match. A cursor this
     * list did not make is a 400 with reason `invalid_cursor`.
     */
    async listHistory(
        filters: AdminOnlineHistoryFilters,
    ): Promise<AppResult<CursorPage<AdminOnlineHistoryItem> & { total: number }>> {
        let cursor: UserOnlineId | undefined
        if (filters.cursor !== undefined) {
            const after = decodeCursor(
                filters.cursor,
                HISTORY_CURSOR_FORMAT,
                onePart(UserOnlineId.parse),
            )
            if (after === null) return Result.err(badRequest('Invalid cursor', 'invalid_cursor'))
            cursor = after
        }
        // One row more than the page tells whether there is a next one; the repository does not
        // cut that row off.
        const limit = Math.min(Math.max(filters.limit ?? 100, 1), MAX_PAGE_LIMIT)
        const countFilters = {
            ...(filters.userId !== undefined && { userId: filters.userId }),
            ...(filters.dateFrom !== undefined && { dateFrom: filters.dateFrom }),
            ...(filters.dateTo !== undefined && { dateTo: filters.dateTo }),
        }

        const [rows, total] = await Promise.all([
            userOnlineRepository.listHistory({
                ...countFilters,
                ...(cursor !== undefined && { cursor }),
                limit: limit + 1,
            }),
            userOnlineRepository.countHistory(countFilters),
        ])

        const page = takePage(rows, limit, (row) => row.id)
        const pageRows = page.items
        const nextCursor =
            page.next === null
                ? null
                : asCursor(encodeCursor(HISTORY_CURSOR_FORMAT, [String(page.next)]))
        const userIds = Array.from(new Set(pageRows.map((row) => row.userId)))
        const users =
            userIds.length > 0 ? await userRepository.findAdminOnlineUsersByIds(userIds) : []
        const usersById = new Map(users.map((user) => [String(user.id), user]))

        return Result.ok({
            items: pageRows
                .map((row) => {
                    const user = usersById.get(String(row.userId))
                    if (user === undefined) {
                        logger.warn(
                            { historyId: String(row.id), userId: toEntityId(row.userId) },
                            'admin_online_history: user not found for history row',
                        )
                        return null
                    }

                    const disconnectedAt = row.disconnectedAt
                    const storedDuration = row.connectionDurationMs
                    const fallbackDuration =
                        disconnectedAt !== null
                            ? Math.max(0, disconnectedAt.getTime() - row.connectedAt.getTime())
                            : null

                    return {
                        id: toEntityId(row.id),
                        userId: toEntityId(row.userId),
                        name: user.name,
                        email: user.email,
                        appType: row.typeApp,
                        connectedAt: toIsoDateTime(row.connectedAt),
                        disconnectedAt: toIsoDateTimeOrNull(disconnectedAt ?? null),
                        connectionDurationMs: storedDuration ?? fallbackDuration,
                        closeCode: row.closeCode,
                        isFirstConnection: row.isFirstConnection,
                        isLastConnection: row.isLastConnection,
                        userAgent: row.userAgent,
                        ipAddress: row.ipAddress,
                    }
                })
                .filter((row): row is AdminOnlineHistoryItem => row !== null),
            total,
            nextCursor,
        })
    },
}
