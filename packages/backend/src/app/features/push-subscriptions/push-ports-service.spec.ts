import { afterEach, describe, expect, it, vi } from 'vitest'

import { uid } from '../../../test-support/ids.js'

// What push adds to the base through app/ports: the claim clean-up, the step after a logout and
// the delivery channel of the notification center. The base side of each port is tested with a
// fake module (test-support/fake-module-ports.ts); here, the module's own entries.

const mocks = vi.hoisted(() => ({
    removeAllOfUser: vi.fn(),
    deleteOwnSubscriptionByEndpoint: vi.fn(),
    sendToUser: vi.fn(),
    logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))
vi.mock('./push-subscription-service.js', () => ({
    pushSubscriptionService: {
        removeAllOfUser: mocks.removeAllOfUser,
        deleteOwnSubscriptionByEndpoint: mocks.deleteOwnSubscriptionByEndpoint,
    },
}))
vi.mock('./push-notification-sender-service.js', () => ({
    pushNotificationSenderService: { sendToUser: mocks.sendToUser },
}))
vi.mock('#logger', () => ({ default: mocks.logger }))

const { pushPorts } = await import('./push-ports-service.js')
const TX = { transaction: true } as never

afterEach(() => {
    vi.clearAllMocks()
})

describe('pushPorts', () => {
    it('a claim removes the subscriptions of the account in its transaction', async () => {
        mocks.removeAllOfUser.mockResolvedValue(2)

        await expect(pushPorts.claimCleanup?.(uid(7), TX)).resolves.toEqual({
            pushSubscriptionsRemoved: 2,
        })
        expect(mocks.removeAllOfUser).toHaveBeenCalledWith(uid(7), TX)
    })

    it('after a logout: the record of the endpoint goes; none without an endpoint', async () => {
        await pushPorts.afterLogout?.(uid(7), {})
        expect(mocks.deleteOwnSubscriptionByEndpoint).not.toHaveBeenCalled()

        await pushPorts.afterLogout?.(uid(7), { pushEndpoint: 'https://push.test/e' })
        expect(mocks.deleteOwnSubscriptionByEndpoint).toHaveBeenCalledWith(
            uid(7),
            'https://push.test/e',
        )
    })

    it('a failed removal after a logout is logged and does not throw', async () => {
        mocks.deleteOwnSubscriptionByEndpoint.mockRejectedValue(new Error('db'))

        await expect(
            pushPorts.afterLogout?.(uid(7), { pushEndpoint: 'https://push.test/e' }),
        ).resolves.toBeUndefined()
        expect(mocks.logger.warn).toHaveBeenCalledWith(
            expect.objectContaining({ userId: '7' }),
            'Logout: removing the push record failed',
        )
    })

    it('the channel is the `push` preference and passes skipIfOnline only when set', async () => {
        const channel = pushPorts.notificationChannel
        expect(channel?.preference).toBe('push')
        const message = { title: 't', body: 'b', url: '/' }

        await channel?.send(uid(7), message, { skipIfOnline: false })
        await channel?.send(uid(7), message, { skipIfOnline: true })

        expect(mocks.sendToUser.mock.calls).toEqual([
            [uid(7), message, {}],
            [uid(7), message, { skipIfOnline: true }],
        ])
    })
})
