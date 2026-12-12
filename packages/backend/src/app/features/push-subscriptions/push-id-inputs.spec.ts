import { afterEach, describe, expect, it, vi } from 'vitest'

import type { PushSubscriptionId, NotificationId } from '#app/shared/domain/ids.js'
import {
    call,
    firstArg,
    notFoundResult,
    REFUSED_IDS,
    USER_7,
} from '../../../test-support/controller-inputs.js'
import { pushSubscriptionRepository } from './push-subscription-repository.js'

// feat-262 (contract table) and feat-263 (ADR 0007), the rows of the `push` module: the
// `:subscriptionId` of a route is refused before the service and passed as a bigint, and a
// subscription id mixes up neither with a user id nor with another table's id. The base rows:
// app/routes/entity-id-inputs.spec.ts, app/shared/domain/ids-call-sites.spec.ts.

const mocks = vi.hoisted(() => ({ getSubscription: vi.fn() }))

vi.mock('#app/features/push-subscriptions/push-subscription-service.js', () => ({
    pushSubscriptionService: { getSubscription: mocks.getSubscription },
}))
vi.mock('#app/features/push-subscriptions/push-notification-sender-service.js', () => ({
    pushNotificationSenderService: {},
}))

const { default: PushSubscriptionController } =
    await import('#app/features/push-subscriptions/push-subscription-controller.js')

afterEach(() => {
    vi.clearAllMocks()
})

describe('feat-262 contract table: push controller inputs', () => {
    const run = (raw: string) =>
        call((c) => PushSubscriptionController.getSubscription(c, USER_7), {
            params: { subscriptionId: raw },
        })
    const got = () => firstArg(mocks.getSubscription, (a) => a[1])

    it.each(REFUSED_IDS)(
        'push :subscriptionId answers %j with 404 before the service',
        async (raw) => {
            mocks.getSubscription.mockResolvedValue(notFoundResult())
            expect(await run(raw)).toBe(404)
            expect(got()).toBeUndefined()
        },
    )

    it('passes a canonical id to the service as a bigint', async () => {
        mocks.getSubscription.mockResolvedValue(notFoundResult())
        await run('42')
        expect(got()).toBe(42n)
    })
})

describe('row id brands: push subscriptions', () => {
    it('refuses a subscription id swapped with the user id or another table', () => {
        const subscriptionId = 4n as PushSubscriptionId
        const notificationId = 4n as NotificationId
        const calls = () => [
            pushSubscriptionRepository.delete(USER_7, subscriptionId),
            // @ts-expect-error a subscription id is not a user id
            pushSubscriptionRepository.delete(subscriptionId, USER_7),
            // @ts-expect-error a notification id is not a subscription id
            pushSubscriptionRepository.findById(notificationId),
        ]
        expect(typeof calls).toBe('function')
    })
})
