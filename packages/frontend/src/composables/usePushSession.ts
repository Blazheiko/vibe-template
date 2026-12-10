import { usePushStore } from '@/stores/push'
import type { ModuleSessionHooks } from '@/composables/useSessionLifecycle'

// What push does around a session, at the slots of useSessionLifecycle.ts.

/**
 * At the start of a session a subscription another account left in this browser is removed, not
 * only when the account page is opened. The sign-out names this browser's endpoint, so the server
 * deletes its record with the session, and the browser's subscription goes once the sign-out went
 * through.
 */
export function usePushSessionHooks(): ModuleSessionHooks {
    const pushStore = usePushStore()
    return {
        start: () => {
            void pushStore.ensurePushSubscriptionsLoaded()
        },
        logoutFields: async () => ({ pushEndpoint: await pushStore.currentPushEndpoint() }),
        afterSignOut: () => pushStore.unsubscribeBrowser(),
    }
}

/** What a sign-out clears of push. */
export function usePushSessionReset(): () => void {
    const pushStore = usePushStore()
    return () => {
        pushStore.resetPushSubscriptionState()
    }
}
