import { ref } from 'vue'
import type { EntityId } from 'shared/brand'
import { defineStore } from 'pinia'
import { pushSubscriptionApi } from '@/utils/api'
import type { GetSubscriptionsResponse, SerializedPushSubscription } from 'shared/responses'
import { PUSH_ENDPOINT_MAX_LENGTH } from 'shared/limits'
import { apiPath } from '@/utils/api-path'
import { createResource, isAbortError } from '@/utils/resource-state'
import { getResponseMessage } from '@/utils/response-normalizer'
import {
    arrayBufferToBase64,
    getBrowserInfo,
    getDeviceType,
    getOSInfo,
    isValidVapidKey,
    urlBase64ToUint8Array,
} from '@/utils/push-device'

// Push notifications: the browser's permission, this browser's subscription, and its record on
// the server. The user-agent and key helpers are in utils/push-device.ts.
//
// The browser keeps its subscription across sign-outs and accounts, and the server sends to
// whoever owns the record, so the two are kept in step (feat-148): "enabled" means this browser's
// subscription is an active record of the signed-in account. A sign-out names this browser's
// endpoint in its request and the server deletes the record with the session, only when the
// session really ended (feat-254); the browser's subscription goes once the sign-out went
// through, and a sign-out the server kept touches neither. A subscription another account left
// in this browser is removed at the next sign-in.

/** How long each push step of a sign-out waits for the push service. */
const RELEASE_TIMEOUT_MS = 3000

/** What the store reads of a subscription of the list route (feat-268: the contract's type). */
type ServerSubscription = Pick<SerializedPushSubscription, 'id' | 'isActive' | 'endpoint'>

/**
 * One spelling for both sides: the server stores the endpoint with upper-case percent escapes
 * and a lower-case host (push-endpoint-policy.ts), the browser hands out its own.
 */
const endpointKey = (endpoint: string): string => {
    try {
        return new URL(endpoint).href.replace(/%[0-9a-f]{2}/gi, (escape) => escape.toUpperCase())
    } catch {
        return endpoint
    }
}

const isSameEndpoint = (a: string, b: string): boolean => endpointKey(a) === endpointKey(b)

/**
 * This browser's subscription, or null. Unlike `serviceWorker.ready` it does not wait for a
 * service worker that was never registered (a dev server): a sign-out must not hang on it.
 */
const currentBrowserSubscription = async (): Promise<PushSubscription | null> => {
    if (!('serviceWorker' in navigator)) return null
    const registration = await navigator.serviceWorker.getRegistration()
    if (registration === undefined) return null
    return await registration.pushManager.getSubscription()
}

/** The subscriptions of an answer of the list route, as its contract types it. */
const serverSubscriptionsOf = (data: GetSubscriptionsResponse | null): ServerSubscription[] =>
    data?.status === 'success' ? (data.subscriptions ?? []) : []
export const usePushStore = defineStore('push', () => {
    const notificationPermission = ref<NotificationPermission>('default')
    const pushSubscription = ref<PushSubscription | null>(null)
    const isSubscribedToPush = ref(false)
    const pushSubscriptionId = ref<EntityId | null>(null)
    const pushSubscriptionsResource = createResource(60_000)
    // True while subscribeToPush is between the browser's subscription and the server's answer:
    // that subscription is not a leftover of another account.
    let isSyncingSubscription = false

    const initNotifications = () => {
        if ('Notification' in window) {
            notificationPermission.value = Notification.permission
        }
    }

    // Ask for the notification permission
    const requestNotificationPermission = async (): Promise<NotificationPermission> => {
        if (!('Notification' in window)) {
            console.warn('This browser does not support notifications')
            return 'denied'
        }

        const permission = await Notification.requestPermission()
        notificationPermission.value = permission
        return permission
    }

    const ensureNotificationPermission = async (): Promise<boolean> => {
        if (notificationPermission.value !== 'granted') {
            const permission = await requestNotificationPermission()
            return permission === 'granted'
        }
        return true
    }

    // Subscribe to push notifications
    const subscribeToPush = async (): Promise<PushSubscription | null> => {
        if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
            console.warn('Push messaging is not supported')
            return null
        }

        try {
            isSyncingSubscription = true
            const registration = await navigator.serviceWorker.ready

            // The browser may already have a subscription: one whose record the server never
            // got (a failed request) or one made under another account.
            let subscription = await registration.pushManager.getSubscription()

            if (subscription === null) {
                const vapidKey = await getVapidPublicKey()
                if (!isValidVapidKey(vapidKey)) {
                    console.error('❌ The VAPID key is not configured or invalid')
                    console.info('💡 To configure the VAPID key:')
                    console.info('1. Generate VAPID keys: npx web-push generate-vapid-keys')
                    console.info(
                        '2. Put the public key in the VITE_VAPID_PUBLIC_KEY environment variable',
                    )
                    console.info(
                        `3. Or configure the ${apiPath('push-subscriptions/vapid-public-key')} endpoint on the server`,
                    )
                    throw new Error('The VAPID key is not configured')
                }

                subscription = await registration.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey: urlBase64ToUint8Array(vapidKey).buffer as ArrayBuffer,
                })
            }

            // The server sends the notifications: the subscription is enabled only once the
            // server has it for this account. A refusal leaves it disabled, and the next
            // attempt posts the same subscription again.
            await sendSubscriptionToServer(subscription)

            pushSubscription.value = subscription
            isSubscribedToPush.value = true

            return subscription
        } catch (error) {
            console.error('Failed to subscribe to push notifications:', error)
            if (error instanceof Error && error.message.includes('VAPID')) {
                // A readable message for the VAPID error
                console.warn(
                    '⚠️ Push notifications are unavailable (the VAPID key is not configured)',
                )
            }
            return null
        } finally {
            isSyncingSubscription = false
        }
    }

    // Unsubscribe from push notifications
    const unsubscribeFromPush = async (): Promise<boolean> => {
        if (!pushSubscription.value) {
            return true
        }

        try {
            const success = await pushSubscription.value.unsubscribe()
            if (success) {
                // Tell the server about the unsubscription
                await removeSubscriptionFromServer()

                pushSubscription.value = null
                isSubscribedToPush.value = false
            }
            return success
        } catch (error) {
            console.error('Failed to unsubscribe from push notifications:', error)
            return false
        }
    }

    // The VAPID public key from the server (the only source)
    const getVapidPublicKey = async (): Promise<string | null> => {
        try {
            const response = await pushSubscriptionApi.getVapidPublicKey()
            if (response.data?.status === 'success' && response.data.vapidPublicKey) {
                return response.data.vapidPublicKey
            }
        } catch (error) {
            console.warn('Failed to get VAPID key from server:', error)
        }

        return null
    }

    // Send the subscription to the server
    const sendSubscriptionToServer = async (subscription: PushSubscription): Promise<void> => {
        try {
            const browserInfo = getBrowserInfo(navigator.userAgent)
            const osInfo = getOSInfo(navigator.userAgent)

            const subscriptionData = {
                endpoint: subscription.endpoint,
                p256dhKey: arrayBufferToBase64(subscription.getKey('p256dh')),
                authKey: arrayBufferToBase64(subscription.getKey('auth')),
                userAgent: navigator.userAgent,
                deviceType: getDeviceType(navigator.userAgent),
                browserName: browserInfo.name,
                browserVersion: browserInfo.version,
                osName: osInfo.name,
                osVersion: osInfo.version,
                timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            }

            const response = await pushSubscriptionApi.createSubscription(subscriptionData)

            if (response.error) {
                console.error('Failed to save subscription to server:', response.error)
                throw new Error(
                    getResponseMessage(
                        response.data,
                        response.error.message || 'Push subscription request failed',
                    ),
                )
            }

            if (response.data?.status === 'success' && response.data.subscription !== undefined) {
                pushSubscriptionId.value = response.data.subscription.id
            }
        } catch (error) {
            console.error('Error sending subscription to server:', error)
            throw error
        }
    }

    // Delete the subscription on the server
    const removeSubscriptionFromServer = async (): Promise<void> => {
        try {
            if (pushSubscriptionId.value !== null) {
                const response = await pushSubscriptionApi.deleteSubscription(
                    pushSubscriptionId.value,
                )

                if (response.error) {
                    console.error('Failed to remove subscription from server:', response.error)
                    throw new Error(
                        getResponseMessage(
                            response.data,
                            response.error.message || 'Push subscription request failed',
                        ),
                    )
                }

                pushSubscriptionId.value = null
            }
        } catch (error) {
            console.error('Error removing subscription from server:', error)
            throw error
        }
    }

    // Load the user's existing subscriptions
    const ensurePushSubscriptionsLoaded = async (): Promise<void> => {
        try {
            await pushSubscriptionsResource.ensureLoaded(async () => {
                const response = await pushSubscriptionApi.getSubscriptions()

                if (response.error) {
                    console.error('Failed to load user subscriptions:', response.error)
                    throw new Error(
                        getResponseMessage(
                            response.data,
                            response.error.message || 'Failed to load push subscriptions',
                        ),
                    )
                }

                const subscriptions = serverSubscriptionsOf(response.data)
                const current = await currentBrowserSubscription()
                const record =
                    current === null
                        ? undefined
                        : subscriptions.find((sub) =>
                              isSameEndpoint(sub.endpoint, current.endpoint),
                          )

                pushSubscriptionId.value = null
                isSubscribedToPush.value = false
                pushSubscription.value = null

                if (current === null) return

                if (record === undefined) {
                    // Not a subscription of this account: another account left it in this
                    // browser. It goes, so its notifications stop arriving here; this account
                    // enables push itself.
                    if (!isSyncingSubscription) {
                        await current.unsubscribe().catch((error: unknown) => {
                            console.warn('Failed to remove a leftover push subscription:', error)
                        })
                    }
                    return
                }

                pushSubscriptionId.value = record.id
                if (record.isActive) {
                    pushSubscription.value = current
                    isSubscribedToPush.value = true
                }
            })
        } catch (error) {
            if (isAbortError(error)) {
                return
            }
            console.error('Error loading user subscriptions:', error)
        }
    }

    /** Runs a step of the sign-out best effort and bounded: it never throws nor waits longer. */
    const bounded = async (step: string, work: () => Promise<unknown>): Promise<void> => {
        let timer: ReturnType<typeof setTimeout> | undefined
        try {
            await Promise.race([
                work(),
                new Promise<void>((resolve) => {
                    timer = setTimeout(resolve, RELEASE_TIMEOUT_MS)
                }),
            ])
        } catch (error) {
            console.warn(`Failed to ${step}:`, error)
        } finally {
            clearTimeout(timer)
        }
    }

    /**
     * This browser's push endpoint, for the sign-out to name (feat-254): the server deletes its
     * record with the session. Bounded and best effort: null when there is no subscription, push
     * is not supported, the push service is slow or fails, or the endpoint is longer than the
     * server takes (a refused body would refuse the sign-out itself).
     */
    const currentPushEndpoint = async (): Promise<string | null> => {
        let endpoint: string | null = null
        await bounded('read the push subscription', async () => {
            const current = await currentBrowserSubscription()
            const value = current?.endpoint ?? ''
            if (value !== '' && value.length <= PUSH_ENDPOINT_MAX_LENGTH) endpoint = value
        })
        return endpoint
    }

    /**
     * A sign-out that went through: the server deleted the record with the session, and the
     * browser's subscription goes too. What is left behind is removed when another account
     * signs in (ensurePushSubscriptionsLoaded).
     */
    const unsubscribeBrowser = (): Promise<void> =>
        bounded('unsubscribe the browser from push', async () => {
            const current = await currentBrowserSubscription()
            if (current !== null) await current.unsubscribe()
        })

    const resetPushSubscriptionState = (): void => {
        pushSubscription.value = null
        isSubscribedToPush.value = false
        pushSubscriptionId.value = null
        pushSubscriptionsResource.reset()
    }

    // Initialise the permission when the store is created
    initNotifications()

    return {
        notificationPermission,
        pushSubscription,
        isSubscribedToPush,
        pushSubscriptionId,
        requestNotificationPermission,
        ensureNotificationPermission,
        subscribeToPush,
        unsubscribeFromPush,
        ensurePushSubscriptionsLoaded,
        currentPushEndpoint,
        unsubscribeBrowser,
        resetPushSubscriptionState,
    }
})
