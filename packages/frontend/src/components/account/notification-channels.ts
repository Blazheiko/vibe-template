import type { NotificationChannel } from 'shared/notifications'

/**
 * The channels the notification preferences show. Mail is the base's; a module adds the channel it
 * delivers through (push). The server keeps a preference of every channel of the catalog
 * (shared/notifications); a channel no module delivers through is not shown.
 */
export const PREFERENCE_CHANNELS: readonly NotificationChannel[] = [
    // @module-slot notification-channels
    'push',
    'email',
]
