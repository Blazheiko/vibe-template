import { useRoute } from 'vue-router'
import { useEventBus } from '@/utils/event-bus'

/**
 * feat-245 (Р15): an action that needs a new sign-in (no step-up can help) asks for one and comes
 * back to this page. feat-286: shared by the sections of the account page.
 */
export function useSignInAgain(): () => Promise<void> {
    const route = useRoute()
    const eventBus = useEventBus()
    return () => {
        eventBus.emit('sign_in_again', route.fullPath)
        return Promise.resolve()
    }
}
