import type { CreateSubscriptionInput, UpdateSubscriptionInput } from 'shared/schemas'
import type { SessionToken } from '#app/shared/domain/secrets.js'
import { PUSH_ENDPOINT_MAX_LENGTH } from 'shared/limits'
import { Result } from 'better-result'
import { pushSubscriptionRepository } from './push-subscription-repository.js'
import type { SerializedPushSubscription } from './push-subscription-transformer.js'
import {
    pushNotificationLogTransformer,
    type SerializedPushNotificationLog,
} from './push-notification-log-transformer.js'
import { pushSubscriptionTransformer } from './push-subscription-transformer.js'
import {
    badRequest,
    conflict,
    internalMessage,
    notFound,
    type AppResult,
} from '#app/shared/errors/errors.js'
import pushConfig from '#config/push.js'
import { canonicalPushEndpoint } from './push-endpoint-policy.js'
import type { DbTransaction } from '#database/transaction.js'
import { getPushSubscriptionStatistics } from './push-subscription-statistics-service.js'
import { withCurrentSession } from '#app/shared/auth/session-guard.js'
import type { UserId, PushSubscriptionId } from '#app/shared/domain/ids.js'

export const pushSubscriptionService = {
    /**
     * Removes every subscription of the user inside the caller's transaction (an account taken
     * over by the mailbox owner keeps no device of the old holder). Returns how many went.
     */
    removeAllOfUser(userId: UserId, tx: DbTransaction): Promise<number> {
        return pushSubscriptionRepository.deleteByUserId(userId, tx)
    },

    async getSubscriptions(userId: UserId): Promise<
        AppResult<{
            subscriptions: ReturnType<typeof pushSubscriptionTransformer.serializeArrayWithLogs>
        }>
    > {
        const subscriptions = await pushSubscriptionRepository.findByUserIdWithLogs(userId)

        return Result.ok({
            subscriptions: pushSubscriptionTransformer.serializeArrayWithLogs(subscriptions),
        })
    },

    /**
     * Written under the user's row lock and only while the request's session is
     * current, so a request admitted before a claim cannot add a device after it.
     */
    async createSubscription(
        userId: UserId,
        payload: CreateSubscriptionInput,
        presentedSessionToken: SessionToken | undefined,
        /**
         * The address the request came from, as the server sees it; never a value
         * from the request body. Without one (a call that is not an HTTP request) none is stored.
         */
        clientIp: string | null = null,
    ): Promise<
        AppResult<{
            subscription: ReturnType<typeof pushSubscriptionTransformer.serialize>
        }>
    > {
        const ipAddress = storableIp(clientIp)
        return await withCurrentSession(userId, presentedSessionToken, (tx) =>
            upsertSubscription(userId, payload, ipAddress, tx),
        )
    },

    async getSubscription(
        userId: UserId,
        subscriptionId: PushSubscriptionId,
    ): Promise<
        AppResult<{
            data: SerializedPushSubscription & { notificationLogs: SerializedPushNotificationLog[] }
        }>
    > {
        const [subscription, logs] = await Promise.all([
            pushSubscriptionRepository.findForUser(userId, subscriptionId),
            pushSubscriptionRepository.getLogsBySubscriptionId(userId, subscriptionId, 10),
        ])

        if (subscription === undefined) {
            return Result.err(notFound('Subscription', 'Subscription not found'))
        }

        return Result.ok({
            data: {
                ...pushSubscriptionTransformer.serialize(subscription),
                notificationLogs: pushNotificationLogTransformer.serializeArray(logs),
            },
        })
    },

    /** Like `createSubscription`, only while the request's session is current. */
    async updateSubscription(
        userId: UserId,
        subscriptionId: PushSubscriptionId,
        payload: UpdateSubscriptionInput,
        presentedSessionToken: SessionToken | undefined,
    ): Promise<
        AppResult<{
            subscription: ReturnType<typeof pushSubscriptionTransformer.serialize>
        }>
    > {
        const updateData = {
            ...(payload.isActive !== undefined ? { isActive: payload.isActive } : {}),
            ...(payload.timezone !== undefined ? { timezone: payload.timezone } : {}),
            ...(payload.deviceType !== undefined ? { deviceType: payload.deviceType } : {}),
            ...(payload.browserName !== undefined ? { browserName: payload.browserName } : {}),
            ...(payload.browserVersion !== undefined
                ? { browserVersion: payload.browserVersion }
                : {}),
            ...(payload.osName !== undefined ? { osName: payload.osName } : {}),
            ...(payload.osVersion !== undefined ? { osVersion: payload.osVersion } : {}),
        }

        return await withCurrentSession(userId, presentedSessionToken, async (tx) => {
            const updated = await pushSubscriptionRepository.update(
                userId,
                subscriptionId,
                updateData,
                tx,
            )
            if (updated === undefined) {
                return Result.err(notFound('Subscription', 'Subscription not found'))
            }
            return Result.ok({ subscription: pushSubscriptionTransformer.serialize(updated) })
        })
    },

    async deleteSubscription(
        userId: UserId,
        subscriptionId: PushSubscriptionId,
    ): Promise<AppResult<{ message: string }>> {
        const deleted = await pushSubscriptionRepository.delete(userId, subscriptionId)
        if (!deleted) {
            return Result.err(notFound('Subscription', 'Subscription not found'))
        }

        return Result.ok({ message: 'Subscription deleted successfully' })
    },

    /**
     * A sign-out that went through removes the record of the browser it came from. Only
     * a record of this user: the endpoint is unique across users, and one that belongs to another
     * account (it moved there on an account switch) stays. Answers whether a record was removed;
     * an endpoint the policy does not allow matches none.
     */
    async deleteOwnSubscriptionByEndpoint(userId: UserId, endpoint: string): Promise<boolean> {
        const canonical = canonicalPushEndpoint(endpoint)
        if (canonical === null) return false
        const record = await pushSubscriptionRepository.findByEndpoint(canonical)
        if (record?.userId !== userId) return false
        // Owner-scoped again: a record that moved to another account meanwhile is not deleted.
        return await pushSubscriptionRepository.delete(userId, record.id)
    },

    async getSubscriptionLogs(
        userId: UserId,
        subscriptionId: PushSubscriptionId,
    ): Promise<
        AppResult<{
            data: SerializedPushNotificationLog[]
        }>
    > {
        const logs = await pushSubscriptionRepository.getLogsBySubscriptionId(
            userId,
            subscriptionId,
            50,
        )

        return Result.ok({ data: pushNotificationLogTransformer.serializeArray(logs) })
    },

    async getSubscriptionStatistics(
        userId: UserId,
        subscriptionId: PushSubscriptionId,
    ): Promise<
        AppResult<{
            data: NonNullable<Awaited<ReturnType<typeof getPushSubscriptionStatistics>>>
        }>
    > {
        const data = await getPushSubscriptionStatistics(userId, subscriptionId)
        if (data === undefined) {
            return Result.err(notFound('Subscription', 'Subscription not found'))
        }

        return Result.ok({ data })
    },

    async deactivateSubscription(
        userId: UserId,
        subscriptionId: PushSubscriptionId,
    ): Promise<
        AppResult<{
            data: ReturnType<typeof pushSubscriptionTransformer.serialize>
        }>
    > {
        const deactivated = await pushSubscriptionRepository.deactivate(userId, subscriptionId)
        if (deactivated === undefined) {
            return Result.err(notFound('Subscription', 'Subscription not found'))
        }

        return Result.ok({
            data: pushSubscriptionTransformer.serialize(deactivated),
        })
    },
}

// push_subscriptions.ip_address is varchar(45): an IPv6 address with an IPv4 tail. An address
// that does not fit (a zone id, a placeholder) is not stored rather than failing the request.
const IP_COLUMN_LENGTH = 45
const storableIp = (ip: string | null | undefined): string | null =>
    typeof ip === 'string' && ip !== '' && ip.length <= IP_COLUMN_LENGTH ? ip : null

async function upsertSubscription(
    userId: UserId,
    payload: CreateSubscriptionInput,
    ipAddress: string | null,
    tx: DbTransaction,
): Promise<AppResult<{ subscription: SerializedPushSubscription }>> {
    // The server POSTs to this URL; only the allowed push services are stored.
    // In its canonical form, so two spellings of one endpoint are one endpoint.
    const endpoint = canonicalPushEndpoint(payload.endpoint)
    if (endpoint === null) {
        return Result.err(badRequest('Push endpoint is not allowed', 'push_endpoint_not_allowed'))
    }
    // The schema checks the length of what the client sent, but the stored form is
    // the canonical one, and `new URL()` percent-encodes a non-ASCII path: 400 Cyrillic letters
    // become 2400 characters, and the INSERT into varchar(500) failed with a 500.
    if (endpoint.length > PUSH_ENDPOINT_MAX_LENGTH) {
        return Result.err(badRequest('Push endpoint is too long', 'push_endpoint_too_long'))
    }

    const existingSubscription = await pushSubscriptionRepository.findByEndpoint(endpoint, tx)

    if (existingSubscription !== undefined) {
        // The endpoint is unique across users. Moving it to another account is
        // allowed only when the caller also proves possession of the browser's
        // keys (same device, account switch); a leaked endpoint alone is not enough.
        const ownedByAnotherUser = existingSubscription.userId !== userId
        const sameKeys =
            existingSubscription.p256dhKey === payload.p256dhKey &&
            existingSubscription.authKey === payload.authKey
        if (ownedByAnotherUser && !sameKeys) {
            return Result.err(conflict('Push subscription belongs to another user'))
        }
        if (ownedByAnotherUser) {
            const limited = await subscriptionLimitReached(userId, tx)
            if (limited !== undefined) return limited
        }

        const updated = await pushSubscriptionRepository.updateByEndpoint(
            userId,
            endpoint,
            {
                p256dhKey: payload.p256dhKey,
                authKey: payload.authKey,
                userAgent: payload.userAgent,
                ipAddress,
                deviceType: payload.deviceType,
                browserName: payload.browserName,
                browserVersion: payload.browserVersion,
                osName: payload.osName,
                osVersion: payload.osVersion,
                timezone: payload.timezone,
                isActive: payload.isActive ?? true,
            },
            tx,
        )
        if (updated === undefined) {
            return Result.err(internalMessage('Failed to update subscription'))
        }

        return Result.ok({
            subscription: pushSubscriptionTransformer.serialize(updated),
        })
    }

    const limited = await subscriptionLimitReached(userId, tx)
    if (limited !== undefined) return limited

    const created = await pushSubscriptionRepository.create(
        {
            endpoint: endpoint,
            p256dhKey: payload.p256dhKey,
            authKey: payload.authKey,
            userAgent: payload.userAgent ?? null,
            ipAddress,
            deviceType: payload.deviceType ?? null,
            browserName: payload.browserName ?? null,
            browserVersion: payload.browserVersion ?? null,
            osName: payload.osName ?? null,
            osVersion: payload.osVersion ?? null,
            timezone: payload.timezone ?? null,
            isActive: payload.isActive ?? true,
            userId,
        },
        tx,
    )

    return Result.ok({
        subscription: pushSubscriptionTransformer.serialize(created),
    })
}

// Counted under the user's row lock that withCurrentSession holds, so two requests cannot both
// pass with one slot left.
async function subscriptionLimitReached(
    userId: UserId,
    tx: DbTransaction,
): Promise<AppResult<never> | undefined> {
    const total = await pushSubscriptionRepository.countByUserId(userId, tx)
    if (total < pushConfig.maxSubscriptionsPerUser) return undefined
    return Result.err(
        conflict('Too many push subscriptions for this account', 'push_subscription_limit'),
    )
}
