import { adminOnlineHistoryService } from './admin-online-history-service.js'
import { mapControllerError, respond } from '#app/shared/errors/controller-error.js'
import { badRequest } from '#app/shared/errors/errors.js'
import type { AdminOnlineHistoryListQuery } from 'shared/schemas'
import type { HttpContext } from '#vendor/types/types.js'
import type { AdminOnlineHistoryListResponse } from 'shared/responses'
import { UserId } from '#app/shared/domain/ids.js'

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

        const result = await adminOnlineHistoryService.listHistory({
            ...(userId !== undefined && { userId }),
            ...(query.cursor !== undefined && { cursor: query.cursor }),
            ...(query.dateFrom !== undefined && { dateFrom: query.dateFrom }),
            ...(query.dateTo !== undefined && { dateTo: query.dateTo }),
            limit: query.limit,
        })

        return respond(context, result, (page) => ({ status: 'success' as const, ...page }))
    },
}
