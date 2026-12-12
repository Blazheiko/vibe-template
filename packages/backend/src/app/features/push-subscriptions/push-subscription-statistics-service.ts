import { pushNotificationLogRepository } from './push-notification-log-repository.js'
import { pushSubscriptionRepository } from './push-subscription-repository.js'
import { nowUnixMs, toIsoDateTime, toIsoDateTimeOrNull, type IsoDateTime } from 'shared/brand'
import { pushSubscriptionTransformer } from './push-subscription-transformer.js'
import type { SerializedPushSubscription } from './push-subscription-transformer.js'
import type { UserId, PushSubscriptionId } from '#app/shared/domain/ids.js'

export interface PushSubscriptionStatistics {
    totalNotifications: number
    sentNotifications: number
    failedNotifications: number
    pendingNotifications: number
    successRate: number
    last7DaysCount: number
    /** ISO strings: the wire shape. */
    lastUsed: IsoDateTime | null
    isActive: boolean
    createdAt: IsoDateTime
}

export interface PushSubscriptionStatisticsResult {
    subscription: SerializedPushSubscription
    statistics: PushSubscriptionStatistics
}

export async function getPushSubscriptionStatistics(
    userId: UserId,
    subscriptionId: PushSubscriptionId,
): Promise<PushSubscriptionStatisticsResult | undefined> {
    const subscription = await pushSubscriptionRepository.findForUser(userId, subscriptionId)
    if (subscription === undefined) {
        return undefined
    }

    // The 7-day boundary comes from the app clock, as before, not from now() in SQL.
    const sevenDaysAgo = new Date(nowUnixMs() - 7 * 24 * 60 * 60 * 1000)
    const counts = await pushNotificationLogRepository.countsBySubscription(
        userId,
        subscriptionId,
        sevenDaysAgo,
    )
    const totalNotifications = counts.total
    const sentNotifications = counts.sent
    const failedNotifications = counts.failed
    const pendingNotifications = counts.pending
    const last7DaysCount = counts.since

    return {
        subscription: pushSubscriptionTransformer.serialize(subscription),
        statistics: {
            totalNotifications,
            sentNotifications,
            failedNotifications,
            pendingNotifications,
            successRate:
                totalNotifications > 0 ? (sentNotifications / totalNotifications) * 100 : 0,
            last7DaysCount,
            lastUsed: toIsoDateTimeOrNull(subscription.lastUsedAt),
            isActive: subscription.isActive,
            createdAt: toIsoDateTime(subscription.createdAt),
        },
    }
}
