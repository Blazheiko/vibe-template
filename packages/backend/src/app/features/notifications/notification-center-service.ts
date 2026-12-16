import { Result } from 'better-result'
import {
    NOTIFICATION_CHANNEL_LOCKED_REASON,
    NOTIFICATION_CHANNEL_UNAVAILABLE_REASON,
    channelPolicyOf,
    resolveNotificationPreferences,
    type NotificationCategory,
    type NotificationChannel,
    type NotificationPreference,
} from 'shared/notifications'
import type { CursorPage, NotificationItem } from 'shared/responses'

import logger from '#vendor/utils/logger.js'
import { notificationPreferenceRepository } from './notification-preference-repository.js'
import { notificationRepository } from './notification-repository.js'
import { userEventBus } from '#app/realtime/user-event-bus.js'
import { badRequest, notFound, type AppError, type AppResult } from '#app/shared/errors/errors.js'
import { notificationTransformer } from './notification-transformer.js'
import { type UserId, NotificationId } from '#app/shared/domain/ids.js'
import { asCursor } from '#app/shared/domain/wire.js'
import { decodeCursor, encodeCursor, onePart, takePage } from '#vendor/utils/db/keyset.js'

// What the notification center answers. Every call is bound to the user of the
// session; a notification of somebody else is answered like a missing one.

const notificationNotFound = (): AppError => notFound('Notification', 'Notification not found')

/** Tells the user's other tabs and devices to read again. Best effort, never awaited. */
const signal = (
    userId: UserId,
    event: 'notifications_changed' | 'notification_preferences_changed',
): void => {
    userEventBus.publishToUser(String(userId), event, {}).catch((err: unknown) => {
        logger.warn({ err, userId: String(userId), event }, 'Notification signal not published')
    })
}

export interface NotificationsPage extends CursorPage<NotificationItem> {
    unreadCount: number
}

/** The cursor format of the notifications: its tag, then the id of the last one of the page. */
const NOTIFICATIONS_CURSOR_FORMAT = 'notifications.v1'

export const notificationCenterService = {
    /**
     * A page of the user's notifications, newest first, with the unread count. A cursor this
     * list did not make is a 400 with reason `invalid_cursor`.
     */
    async list(
        userId: UserId,
        options: { unread: boolean; cursor: string | undefined; limit: number },
    ): Promise<AppResult<NotificationsPage>> {
        let after: NotificationId | null = null
        if (options.cursor !== undefined) {
            after = decodeCursor(
                options.cursor,
                NOTIFICATIONS_CURSOR_FORMAT,
                onePart(NotificationId.parse),
            )
            if (after === null) return Result.err(badRequest('Invalid cursor', 'invalid_cursor'))
        }
        const rows = await notificationRepository.page(userId, {
            unread: options.unread,
            after,
            limit: options.limit,
        })
        const page = takePage(rows, options.limit, (row) => row.id)
        const unreadCount = await notificationRepository.countUnread(userId)
        return Result.ok({
            items: page.items.map((row) => notificationTransformer.serialize(row)),
            nextCursor:
                page.next === null
                    ? null
                    : asCursor(encodeCursor(NOTIFICATIONS_CURSOR_FORMAT, [String(page.next)])),
            unreadCount,
        })
    },

    async unreadCount(userId: UserId): Promise<AppResult<{ unreadCount: number }>> {
        return Result.ok({ unreadCount: await notificationRepository.countUnread(userId) })
    },

    /** Idempotent: a notification read already answers its link again. */
    async markRead(
        userId: UserId,
        id: NotificationId,
    ): Promise<AppResult<{ link: string | null; unreadCount: number }>> {
        const read = await notificationRepository.markRead(userId, id)
        if (read === null) return Result.err(notificationNotFound())
        signal(userId, 'notifications_changed')
        return Result.ok({
            link: read.link,
            unreadCount: await notificationRepository.countUnread(userId),
        })
    },

    /** Every notification with `id <= upTo`, older pages included. */
    async readAll(
        userId: UserId,
        upTo: NotificationId,
    ): Promise<AppResult<{ unreadCount: number }>> {
        await notificationRepository.markAllUpTo(userId, upTo)
        signal(userId, 'notifications_changed')
        return Result.ok({ unreadCount: await notificationRepository.countUnread(userId) })
    },

    async getPreferences(userId: UserId): Promise<AppResult<NotificationPreference[]>> {
        const rows = await notificationPreferenceRepository.findByUserId(userId)
        return Result.ok(resolveNotificationPreferences(rows))
    },

    /** One cell of the matrix; a locked or absent channel is refused. */
    async updatePreference(
        userId: UserId,
        input: { category: NotificationCategory; channel: NotificationChannel; enabled: boolean },
    ): Promise<AppResult<NotificationPreference[]>> {
        const policy = channelPolicyOf(input.category, input.channel)
        if (policy === undefined) {
            return Result.err(
                badRequest(
                    'This category has no such channel',
                    NOTIFICATION_CHANNEL_UNAVAILABLE_REASON,
                ),
            )
        }
        if (policy.locked) {
            return Result.err(
                badRequest('This channel cannot be changed', NOTIFICATION_CHANNEL_LOCKED_REASON),
            )
        }
        await notificationPreferenceRepository.upsert(
            userId,
            input.category,
            input.channel,
            input.enabled,
        )
        signal(userId, 'notification_preferences_changed')
        return this.getPreferences(userId)
    },
}
