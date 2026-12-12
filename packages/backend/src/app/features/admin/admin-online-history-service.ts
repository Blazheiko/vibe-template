import { userOnlineRepository } from '#app/shared/communication/user-online-repository.js'
import { userRepository } from '#app/shared/user/user-repository.js'
import { asCursor } from '#app/shared/domain/wire.js'
import {
    toIsoDateTime,
    toIsoDateTimeOrNull,
    type EntityId,
    type IsoDateTime,
    type Cursor,
} from 'shared/brand'
import { MAX_PAGE_LIMIT } from 'shared/schemas'
import logger from '#vendor/utils/logger.js'
import { type UserOnlineId, type UserId, toEntityId } from '#app/shared/domain/ids.js'

interface AdminOnlineHistoryFilters {
    userId?: UserId
    dateFrom?: Date
    dateTo?: Date
    cursor?: UserOnlineId
    limit?: number
}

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
    async listHistory(filters: AdminOnlineHistoryFilters): Promise<{
        items: AdminOnlineHistoryItem[]
        total: number
        limit: number
        nextCursor: Cursor | null
        hasMore: boolean
    }> {
        // One row more than the page tells whether there is a next one; the repository does not
        // cut that row off.
        const limit = Math.min(Math.max(filters.limit ?? 100, 1), MAX_PAGE_LIMIT)
        const countFilters = {
            ...(filters.userId !== undefined && { userId: filters.userId }),
            ...(filters.dateFrom !== undefined && { dateFrom: filters.dateFrom }),
            ...(filters.dateTo !== undefined && { dateTo: filters.dateTo }),
        }

        const [rows, total] = await Promise.all([
            userOnlineRepository.listHistory({ ...filters, limit: limit + 1 }),
            userOnlineRepository.countHistory(countFilters),
        ])

        const hasMore = rows.length > limit
        const pageRows = hasMore ? rows.slice(0, limit) : rows
        const lastRow = pageRows.at(-1)
        const nextCursor = hasMore && lastRow !== undefined ? asCursor(String(lastRow.id)) : null
        const userIds = Array.from(new Set(pageRows.map((row) => row.userId)))
        const users =
            userIds.length > 0 ? await userRepository.findAdminOnlineUsersByIds(userIds) : []
        const usersById = new Map(users.map((user) => [String(user.id), user]))

        return {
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
            limit,
            nextCursor,
            hasMore,
        }
    },
}
