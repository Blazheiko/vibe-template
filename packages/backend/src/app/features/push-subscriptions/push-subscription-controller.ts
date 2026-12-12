import type { HttpContext } from '#vendor/types/types.js'
import { presentedSessionTokenOf } from '#app/shared/domain/secrets.js'
import { PushSubscriptionId, type UserId } from '#app/shared/domain/ids.js'
import type { ParamsOf } from '#vendor/routing/contract-types.js'
import type { pushSubscriptionContracts } from 'shared/contracts'
import { getTypedPayload } from '#vendor/validation/get-typed-payload.js'
import { mapControllerError, respond } from '#app/shared/errors/controller-error.js'
import { pushSubscriptionService } from './push-subscription-service.js'
import { pushNotificationSenderService } from './push-notification-sender-service.js'
import {
    internalMessage,
    notFound,
    sessionRevoked,
    type AppError,
} from '#app/shared/errors/errors.js'
import type {
    GetSubscriptionsResponse,
    CreateSubscriptionResponse,
    GetSubscriptionResponse,
    UpdateSubscriptionResponse,
    DeleteSubscriptionResponse,
    GetSubscriptionLogsResponse,
    GetSubscriptionStatisticsResponse,
    DeactivateSubscriptionResponse,
    GetVapidPublicKeyResponse,
    TestPushResponse,
} from 'shared'
import type {
    CreateSubscriptionInput,
    EmptyFormInput,
    PushSubscriptionTestInput,
    UpdateSubscriptionInput,
} from 'shared/schemas'

// Non-numeric ids (e.g. GET /test-push, which now only exists as POST) are the
// same "not found" as someone else's subscription, instead of a BigInt 500.
// Each method below reads the parameters of its own contract: a `:subscriptionId`
// renamed in one of them stops the build here.
function resolveSubscriptionId(params: {
    readonly subscriptionId: string
}): PushSubscriptionId | null {
    return PushSubscriptionId.parse(params.subscriptionId)
}

type Pc = typeof pushSubscriptionContracts

const subscriptionNotFound = (): AppError => notFound('Subscription', 'Subscription not found')

export default {
    getVapidPublicKey: async (context: HttpContext): Promise<GetVapidPublicKeyResponse> => {
        const vapidPublicKey = pushNotificationSenderService.getVapidPublicKey()
        if (vapidPublicKey === '') {
            return mapControllerError(context, internalMessage('VAPID keys not configured'))
        }

        return Promise.resolve({ status: 'success', vapidPublicKey })
    },

    getSubscriptions: async (
        context: HttpContext,
        userId: UserId,
    ): Promise<GetSubscriptionsResponse> => {
        const result = await pushSubscriptionService.getSubscriptions(userId)
        return respond(context, result, (value) => ({
            status: 'success',
            subscriptions: value.subscriptions,
        }))
    },

    createSubscription: async (
        context: HttpContext<CreateSubscriptionInput>,
        userId: UserId,
    ): Promise<CreateSubscriptionResponse> => {
        const payload = getTypedPayload(context)
        const result = await pushSubscriptionService.createSubscription(
            userId,
            payload,
            presentedSessionTokenOf(context.auth.getPresentedUserToken()),
            context.httpData.ip ?? null,
        )
        return respond(context, result, (value) => ({
            status: 'success',
            subscription: value.subscription,
        }))
    },

    getSubscription: async (
        context: HttpContext<unknown, null, ParamsOf<Pc['get']>>,
        userId: UserId,
    ): Promise<GetSubscriptionResponse> => {
        const subscriptionId = resolveSubscriptionId(context.httpData.params)
        if (subscriptionId === null) {
            return mapControllerError(context, subscriptionNotFound())
        }
        const result = await pushSubscriptionService.getSubscription(userId, subscriptionId)
        return respond(context, result, (value) => ({
            status: 'success',
            data: value.data,
        }))
    },

    updateSubscription: async (
        context: HttpContext<UpdateSubscriptionInput, null, ParamsOf<Pc['update']>>,
        userId: UserId,
    ): Promise<UpdateSubscriptionResponse> => {
        const subscriptionId = resolveSubscriptionId(context.httpData.params)
        if (subscriptionId === null) {
            return mapControllerError(context, subscriptionNotFound())
        }
        const payload = getTypedPayload(context)

        const result = await pushSubscriptionService.updateSubscription(
            userId,
            subscriptionId,
            payload,
            presentedSessionTokenOf(context.auth.getPresentedUserToken()),
        )
        return respond(context, result, (value) => ({
            status: 'success',
            subscription: value.subscription,
        }))
    },

    deleteSubscription: async (
        context: HttpContext<unknown, null, ParamsOf<Pc['remove']>>,
        userId: UserId,
    ): Promise<DeleteSubscriptionResponse> => {
        const subscriptionId = resolveSubscriptionId(context.httpData.params)
        if (subscriptionId === null) {
            return mapControllerError(context, subscriptionNotFound())
        }
        const result = await pushSubscriptionService.deleteSubscription(userId, subscriptionId)
        return respond(context, result, (value) => ({ status: 'success', message: value.message }))
    },

    getSubscriptionLogs: async (
        context: HttpContext<unknown, null, ParamsOf<Pc['logs']>>,
        userId: UserId,
    ): Promise<GetSubscriptionLogsResponse> => {
        const subscriptionId = resolveSubscriptionId(context.httpData.params)
        if (subscriptionId === null) {
            return mapControllerError(context, subscriptionNotFound())
        }
        const result = await pushSubscriptionService.getSubscriptionLogs(userId, subscriptionId)
        return respond(context, result, (value) => ({ status: 'success', data: value.data }))
    },

    getSubscriptionStatistics: async (
        context: HttpContext<unknown, null, ParamsOf<Pc['statistics']>>,
        userId: UserId,
    ): Promise<GetSubscriptionStatisticsResponse> => {
        const subscriptionId = resolveSubscriptionId(context.httpData.params)
        if (subscriptionId === null) {
            return mapControllerError(context, subscriptionNotFound())
        }
        const result = await pushSubscriptionService.getSubscriptionStatistics(
            userId,
            subscriptionId,
        )
        return respond(context, result, (value) => ({
            status: 'success',
            data: value.data,
        }))
    },

    deactivateSubscription: async (
        context: HttpContext<EmptyFormInput, null, ParamsOf<Pc['deactivate']>>,
        userId: UserId,
    ): Promise<DeactivateSubscriptionResponse> => {
        const subscriptionId = resolveSubscriptionId(context.httpData.params)
        if (subscriptionId === null) {
            return mapControllerError(context, subscriptionNotFound())
        }
        const result = await pushSubscriptionService.deactivateSubscription(userId, subscriptionId)
        return respond(context, result, (value) => ({
            status: 'success',
            data: value.data,
        }))
    },

    testPush: async (
        context: HttpContext<PushSubscriptionTestInput>,
        userId: UserId,
    ): Promise<TestPushResponse> => {
        if (!pushNotificationSenderService.isConfigured()) {
            return mapControllerError(context, internalMessage('VAPID keys not configured'))
        }

        const payload = getTypedPayload(context)
        const title = payload.title ?? 'Test Push'
        const body = payload.body ?? 'This is a test push notification'

        // A logout in another tab deletes this session's record after the request was
        // let in; nothing is pushed on its behalf then.
        if (!(await context.session.isStored())) {
            return mapControllerError(context, sessionRevoked())
        }

        const result = await pushNotificationSenderService.sendToUser(userId, {
            title,
            body,
            url: '/',
            tag: 'test-push',
            data: { type: 'test' },
        })

        return {
            status: 'success',
            message: `Sent: ${String(result.sent)}, Failed: ${String(result.failed)}`,
            sent: result.sent,
            failed: result.failed,
        }
    },
}
