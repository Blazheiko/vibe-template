// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

// The session of the `push` module (src/modules/push): what it does at the start of a session,
// around a sign-out and at the reset. How the base runs these steps (the order, a failure that
// never holds the sign-out): composables/__tests__/useSessionLifecycle.spec.ts.

const pushStore = vi.hoisted(() => ({
    ensurePushSubscriptionsLoaded: vi.fn(),
    currentPushEndpoint: vi.fn(),
    unsubscribeBrowser: vi.fn(),
    resetPushSubscriptionState: vi.fn(),
}))
vi.mock('@/stores/push', () => ({ usePushStore: () => pushStore }))

const { usePushModuleSessionHooks, usePushModuleSessionReset } = await import('@/modules/push')

beforeEach(() => {
    vi.clearAllMocks()
})

describe('the push module in the session', () => {
    it('a session start loads the subscriptions of this browser', () => {
        pushStore.ensurePushSubscriptionsLoaded.mockResolvedValue(undefined)

        usePushModuleSessionHooks().start?.()

        expect(pushStore.ensurePushSubscriptionsLoaded).toHaveBeenCalledOnce()
    })

    it('the logout request names the endpoint of this browser, or none', async () => {
        const hooks = usePushModuleSessionHooks()
        pushStore.currentPushEndpoint.mockResolvedValueOnce('https://push.test/e')
        pushStore.currentPushEndpoint.mockResolvedValueOnce(null)

        expect(await hooks.logoutFields?.()).toEqual({ pushEndpoint: 'https://push.test/e' })
        expect(await hooks.logoutFields?.()).toEqual({ pushEndpoint: null })
    })

    it('after the sign-out the browser unsubscribes; the reset clears the state', async () => {
        pushStore.unsubscribeBrowser.mockResolvedValue(undefined)

        await usePushModuleSessionHooks().afterSignOut?.()
        usePushModuleSessionReset()()

        expect(pushStore.unsubscribeBrowser).toHaveBeenCalledOnce()
        expect(pushStore.resetPushSubscriptionState).toHaveBeenCalledOnce()
    })
})
