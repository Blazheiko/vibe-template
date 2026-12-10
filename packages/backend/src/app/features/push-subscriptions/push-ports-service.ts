import logger from '#logger'
import type { ModulePorts } from '#app/ports/types.js'
import { pushNotificationSenderService } from './push-notification-sender-service.js'
import { pushSubscriptionService } from './push-subscription-service.js'

// What push adds to the base (app/ports): a claim removes the account's subscriptions, a logout
// the record of the browser that signed out, and the notification center delivers through it.

export const pushPorts: ModulePorts = {
    claimCleanup: async (userId, tx) => ({
        pushSubscriptionsRemoved: await pushSubscriptionService.removeAllOfUser(userId, tx),
    }),
    /**
     * The push record of the browser that signed out goes once its session is gone, so the
     * account's notifications stop arriving there. After the session's deletion, not before it:
     * a logout the row lock defers (`logout_retry`) keeps the session, and a record removed ahead
     * of it would leave a signed-in browser without push.
     */
    afterLogout: async (userId, { pushEndpoint }) => {
        if (pushEndpoint === undefined) return
        try {
            await pushSubscriptionService.deleteOwnSubscriptionByEndpoint(userId, pushEndpoint)
        } catch (err) {
            logger.warn({ err, userId: String(userId) }, 'Logout: removing the push record failed')
        }
    },
    notificationChannel: {
        preference: 'push',
        async send(userId, message, { skipIfOnline }) {
            await pushNotificationSenderService.sendToUser(
                userId,
                message,
                skipIfOnline ? { skipIfOnline: true } : {},
            )
        },
    },
}
