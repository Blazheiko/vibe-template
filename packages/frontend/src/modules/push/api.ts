import { callApi } from '@/utils/api-client'
import type { CreateSubscriptionInput, PushSubscriptionTestInput } from 'shared/schemas'
import { pushSubscriptionContracts } from 'shared/contracts'

// The push-subscriptions routes go through their contracts (docs/adr/0005-route-contracts.md):
// the method, the path, the body and the answer of each call are the contract's.
export const pushSubscriptionApi = {
    getSubscriptions: () => callApi(pushSubscriptionContracts.list),

    createSubscription: (body: CreateSubscriptionInput) =>
        callApi(pushSubscriptionContracts.create, { body }),

    deleteSubscription: (subscriptionId: string) =>
        callApi(pushSubscriptionContracts.remove, { params: { subscriptionId } }),

    getVapidPublicKey: () => callApi(pushSubscriptionContracts.vapidPublicKey),

    testPush: (body: PushSubscriptionTestInput = {}) =>
        callApi(pushSubscriptionContracts.testPush, { body }),
}
