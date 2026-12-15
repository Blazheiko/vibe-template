import type { HttpContext } from '#vendor/types/types.js'
import type { AdminAuditEventsQuery } from 'shared/schemas'
import type { AdminAuditEventsResponse } from 'shared/responses'
import { mapControllerError, respond } from '#app/shared/errors/controller-error.js'
import { UserId } from '#app/shared/domain/ids.js'
import { badRequest } from '#app/shared/errors/errors.js'
import { auditEventsQueryService } from './audit-events-query-service.js'
import { guardedRoleOf } from '#app/shared/http/audit-actor.js'
import { roleHasPermission } from 'shared/access'

// GET /admin/audit-events. The query schema has checked the shape of every filter;
// an id PostgreSQL's bigint cannot hold is refused here with 400 instead of reaching the query.
export default {
    list: async (
        context: HttpContext<unknown, AdminAuditEventsQuery>,
        _userId: UserId,
    ): Promise<AdminAuditEventsResponse> => {
        const query = context.httpData.query
        const actorUserId =
            query.actorUserId === undefined ? undefined : UserId.parse(query.actorUserId)
        const targetUserId =
            query.targetUserId === undefined ? undefined : UserId.parse(query.targetUserId)
        if (actorUserId === null || targetUserId === null) {
            return mapControllerError(context, badRequest('Invalid user id', 'invalid_user_id'))
        }
        // Without audit.read the reader sees the sign-in and session events only.
        const scope = roleHasPermission(guardedRoleOf(context), 'audit.read') ? 'all' : 'account'
        const result = await auditEventsQueryService.list(
            {
                ...(query.action !== undefined && { actions: query.action }),
                ...(query.group !== undefined && { group: query.group }),
                ...(actorUserId !== undefined && { actorUserId }),
                ...(targetUserId !== undefined && { targetUserId }),
                ...(query.targetType !== undefined && { targetType: query.targetType }),
                ...(query.targetId !== undefined && { targetId: query.targetId }),
                ...(query.requestId !== undefined && { requestId: query.requestId }),
                ...(query.from !== undefined && { from: query.from }),
                ...(query.to !== undefined && { to: query.to }),
                ...(query.cursor !== undefined && { cursor: query.cursor }),
                limit: query.limit,
            },
            scope,
        )
        return respond(context, result, (value) => ({
            status: 'success' as const,
            items: value.items,
            nextCursor: value.nextCursor,
        }))
    },
}
