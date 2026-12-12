import { adminOnlineHistoryService } from './admin-online-history-service.js'
import { mapControllerError } from '#app/shared/errors/controller-error.js'
import { badRequest } from '#app/shared/errors/errors.js'
import type { AdminOnlineHistoryListQuery } from 'shared/schemas'
import type { HttpContext } from '#vendor/types/types.js'
import type { AdminOnlineHistoryListResponse } from 'shared/responses'
import { UserId, UserOnlineId } from '#app/shared/domain/ids.js'

export default {
    list: async (
        context: HttpContext<unknown, AdminOnlineHistoryListQuery>,
        _userId: UserId,
    ): Promise<AdminOnlineHistoryListResponse> => {
        const query = context.httpData.query

        let userId: UserId | undefined
        if (query.userId !== undefined && query.userId !== '') {
            const parsed = UserId.parse(query.userId)
            if (parsed === null) {
                return mapControllerError(context, badRequest('userId must be a numeric string'))
            }
            userId = parsed
        }

        let cursor: UserOnlineId | undefined
        if (query.cursor !== undefined && query.cursor !== '') {
            const parsed = UserOnlineId.parse(query.cursor)
            if (parsed === null) {
                return mapControllerError(context, badRequest('cursor must be a numeric string'))
            }
            cursor = parsed
        }

        const result = await adminOnlineHistoryService.listHistory({
            ...(userId !== undefined && { userId }),
            ...(cursor !== undefined && { cursor }),
            ...(query.dateFrom !== undefined && { dateFrom: query.dateFrom }),
            ...(query.dateTo !== undefined && { dateTo: query.dateTo }),
            limit: query.limit,
        })

        return {
            status: 'success',
            items: result.items,
            total: result.total,
            limit: result.limit,
            nextCursor: result.nextCursor,
            hasMore: result.hasMore,
        }
    },
}
