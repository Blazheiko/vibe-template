import {
    CreateSubscriptionInputSchema,
    EmptyFormInputSchema,
    PushSubscriptionTestInputSchema,
    UpdateSubscriptionInputSchema,
} from 'shared/schemas'
import {
    CreateSubscriptionResponseSchema,
    DeactivateSubscriptionResponseSchema,
    DeleteSubscriptionResponseSchema,
    GetSubscriptionLogsResponseSchema,
    GetSubscriptionResponseSchema,
    GetSubscriptionsResponseSchema,
    GetSubscriptionStatisticsResponseSchema,
    GetVapidPublicKeyResponseSchema,
    TestPushResponseSchema,
    UpdateSubscriptionResponseSchema,
} from 'shared/responses'
import { pushSubscriptionContracts as contracts } from 'shared/contracts'

import type { HttpRouteList } from '#app/routing/contract-registry.js'
import {
    authenticatedGroup,
    defineAuthenticatedRoute,
    defineRoute,
} from '#app/routing/contract-route.js'
import PushSubscriptionController from './push-subscription-controller.js'

// Push subscriptions: each route names its contract and its schemas here
// (docs/adr/0005-route-contracts.md, "Схеми біля маршруту"). The VAPID key is public; every other
// route is for the signed-in user. The public group comes first: its fixed path is registered
// before the `:subscriptionId` routes, as it was in one group.
export const pushSubscriptionRoutes: HttpRouteList = [
    {
        group: [
            defineRoute({
                contract: contracts.vapidPublicKey,
                schemas: { response: GetVapidPublicKeyResponseSchema },
                handler: PushSubscriptionController.getVapidPublicKey,
                description: 'Get VAPID public key for push subscriptions',
            }),
        ],
        description: 'Push Subscription routes (public)',
        middlewares: ['session_web', 'csrf_guard'],
        prefix: 'push-subscriptions',
    },
    authenticatedGroup({
        group: [
            defineAuthenticatedRoute({
                contract: contracts.testPush,
                schemas: {
                    body: PushSubscriptionTestInputSchema,
                    response: TestPushResponseSchema,
                },
                handler: PushSubscriptionController.testPush,
                description: 'Send a test push notification to the current user',
                // Every call fans out to all the user's devices.
                rateLimit: { windowMs: 60_000, maxRequests: 5 },
            }),
            defineAuthenticatedRoute({
                contract: contracts.list,
                schemas: { response: GetSubscriptionsResponseSchema },
                handler: PushSubscriptionController.getSubscriptions,
            }),
            defineAuthenticatedRoute({
                contract: contracts.create,
                schemas: {
                    body: CreateSubscriptionInputSchema,
                    response: CreateSubscriptionResponseSchema,
                },
                handler: PushSubscriptionController.createSubscription,
            }),
            defineAuthenticatedRoute({
                contract: contracts.get,
                schemas: { response: GetSubscriptionResponseSchema },
                handler: PushSubscriptionController.getSubscription,
            }),
            defineAuthenticatedRoute({
                contract: contracts.update,
                schemas: {
                    body: UpdateSubscriptionInputSchema,
                    response: UpdateSubscriptionResponseSchema,
                },
                handler: PushSubscriptionController.updateSubscription,
            }),
            defineAuthenticatedRoute({
                contract: contracts.remove,
                schemas: { response: DeleteSubscriptionResponseSchema },
                handler: PushSubscriptionController.deleteSubscription,
            }),
            defineAuthenticatedRoute({
                contract: contracts.logs,
                schemas: { response: GetSubscriptionLogsResponseSchema },
                handler: PushSubscriptionController.getSubscriptionLogs,
            }),
            defineAuthenticatedRoute({
                contract: contracts.statistics,
                schemas: { response: GetSubscriptionStatisticsResponseSchema },
                handler: PushSubscriptionController.getSubscriptionStatistics,
            }),
            defineAuthenticatedRoute({
                contract: contracts.deactivate,
                schemas: {
                    body: EmptyFormInputSchema,
                    response: DeactivateSubscriptionResponseSchema,
                },
                handler: PushSubscriptionController.deactivateSubscription,
            }),
        ],
        description: 'Push Subscription routes',
        middlewares: ['session_web', 'csrf_guard'],
        prefix: 'push-subscriptions',
    }),
]
