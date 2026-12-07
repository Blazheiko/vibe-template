import { Result } from 'better-result'

import type {
    ListNotificationsQuery,
    ReadAllNotificationsInput,
    UpdateNotificationPreferenceInput,
} from 'shared/schemas'
import type {
    ListNotificationsResponse,
    MarkNotificationReadResponse,
    NotificationPreferencesResponse,
    ReadAllNotificationsResponse,
    UnreadNotificationsCountResponse,
} from 'shared/responses'

import type { HttpContext } from '#vendor/types/types.js'
import { getTypedPayload } from '#vendor/utils/validation/get-typed-payload.js'
import type { SuccessValue } from '#app/routing/contract-route.js'
import { parseNotificationId, type NotificationId, type UserId } from '#app/domain/ids.js'
import { notificationCenterService } from '#app/services/notifications/notification-center-service.js'
import { badRequest, notFound, type AppResult } from '#app/services/shared/errors.js'

// The notification center of the signed-in user. The handlers belong to an authenticated group:
// each gets the user id, and answers an AppResult the route turns into the body. An id is parsed
// to a bigint PostgreSQL can hold before any query (parseNotificationId): a path id outside it is
// answered like a missing notification, a cursor or bound outside it is a bad request.

type Answer<TResponse> = Promise<AppResult<SuccessValue<TResponse>>>

export default {
    list: async (
        context: HttpContext<unknown, ListNotificationsQuery>,
        userId: UserId,
    ): Answer<ListNotificationsResponse> => {
        const { unread, before, limit } = context.httpData.query
        let beforeId: NotificationId | null = null
        if (before !== undefined) {
            beforeId = parseNotificationId(before)
            if (beforeId === null) return Result.err(badRequest('Invalid cursor', 'invalid_cursor'))
        }
        return notificationCenterService.list(userId, {
            unread: unread === '1',
            before: beforeId,
            limit,
        })
    },

    unreadCount: (
        _context: HttpContext,
        userId: UserId,
    ): Answer<UnreadNotificationsCountResponse> => notificationCenterService.unreadCount(userId),

    markRead: async (
        context: HttpContext<unknown, null, { id: string }>,
        userId: UserId,
    ): Answer<MarkNotificationReadResponse> => {
        const id = parseNotificationId(context.httpData.params.id)
        // Not an id of anything: the same answer as a notification of another user.
        if (id === null) return Result.err(notFound('Notification', 'Notification not found'))
        return notificationCenterService.markRead(userId, id)
    },

    readAll: async (
        context: HttpContext<ReadAllNotificationsInput>,
        userId: UserId,
    ): Answer<ReadAllNotificationsResponse> => {
        const upTo = parseNotificationId(getTypedPayload(context).upTo)
        if (upTo === null) return Result.err(badRequest('Invalid upTo', 'invalid_up_to'))
        return notificationCenterService.readAll(userId, upTo)
    },

    getPreferences: async (
        _context: HttpContext,
        userId: UserId,
    ): Answer<NotificationPreferencesResponse> => {
        const result = await notificationCenterService.getPreferences(userId)
        return result.map((preferences) => ({ preferences }))
    },

    updatePreference: async (
        context: HttpContext<UpdateNotificationPreferenceInput>,
        userId: UserId,
    ): Answer<NotificationPreferencesResponse> => {
        const result = await notificationCenterService.updatePreference(
            userId,
            getTypedPayload(context),
        )
        return result.map((preferences) => ({ preferences }))
    },
}
