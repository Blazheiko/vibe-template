import { defineAsyncComponent } from 'vue'
import type { NotificationChannel } from 'shared/notifications'
import type { ModuleAccountSection } from '@/components/account/account-sections'
import type { ModuleSessionHooks } from '@/composables/useSessionLifecycle'
import { usePushStore } from '@/stores/push'

// The public entry of the `push` module in the frontend (modules/push/module.json): what the
// assembly points take from it, each at its named slot (`// @module-slot <name>`): the session
// (start, sign-out, reset), the account page and the channels of the notification preferences.
// The base code imports the module only here (module-boundary.spec.ts). The settings section loads
// with the account page.

/**
 * The `session-hooks` slot of composables/useSessionLifecycle.ts. At the start of a session a
 * subscription another account left in this browser is removed, not only when the account page is
 * opened. The sign-out names this browser's endpoint, so the server deletes its record with the
 * session, and the browser's subscription goes once the sign-out went through.
 */
export function usePushModuleSessionHooks(): ModuleSessionHooks {
    const pushStore = usePushStore()
    return {
        start: () => {
            void pushStore.ensurePushSubscriptionsLoaded()
        },
        logoutFields: async () => ({ pushEndpoint: await pushStore.currentPushEndpoint() }),
        afterSignOut: () => pushStore.unsubscribeBrowser(),
    }
}

/** The `session-reset` slot of composables/useSessionLifecycle.ts. */
export function usePushModuleSessionReset(): () => void {
    const pushStore = usePushStore()
    return () => {
        pushStore.resetPushSubscriptionState()
    }
}

/** The `account-settings` slot of components/account/account-sections.ts. */
export const pushModuleAccountSections: readonly ModuleAccountSection[] = [
    {
        id: 'push',
        title: 'account.settings.pushNotifications',
        component: defineAsyncComponent(
            () => import('@/components/account/AccountPushSettings.vue'),
        ),
    },
]

/** The `notification-channels` slot of components/account/notification-channels.ts. */
export const pushModuleNotificationChannels: readonly NotificationChannel[] = ['push']
