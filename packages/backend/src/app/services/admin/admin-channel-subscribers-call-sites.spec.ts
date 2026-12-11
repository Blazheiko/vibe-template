import { describe, expect, it } from 'vitest'
import { diffMs, ms, nowUnixMs, seconds, unixSecondsOf } from 'shared/brand'

import type { MyWebSocket } from '#vendor/types/types.js'
import {
    NO_STAFF_DEADLINE,
    type staffSessionDeadline as StaffSessionDeadline,
} from '#app/services/auth/mfa/staff-policy.js'
import type { adminChannelSubscribers as Subscribers } from './admin-channel-subscribers.js'

// The calls behind `() =>` never run; the compiler checks the cases.

// The staff deadline of the admin WS channel is an instant from the policy to the
// pre-publish check.
describe('the admin channel deadline is UnixMs', () => {
    it('only an instant in ms reaches the registry and its check', () => {
        const subscribers = {} as typeof Subscribers
        const deadlineOf = (() => null) as typeof StaffSessionDeadline
        const ws = {} as MyWebSocket
        const deadline = deadlineOf(undefined)
        const typeCases = (): unknown[] => [
            () => {
                if (deadline !== null) subscribers.set(ws, deadline)
            },
            subscribers.dropExpired(nowUnixMs()),
            () => {
                subscribers.set(ws, NO_STAFF_DEADLINE)
            },
            // Never is no instant; arithmetic needs the narrowing first.
            deadline === null || deadline === NO_STAFF_DEADLINE ? 0 : diffMs(deadline, nowUnixMs()),
            // @ts-expect-error a deadline that may be never is not an instant
            deadline === null ? 0 : diffMs(deadline, nowUnixMs()),
            // @ts-expect-error never is not an instant
            diffMs(NO_STAFF_DEADLINE, nowUnixMs()),
            () => {
                // @ts-expect-error a duration is not a deadline
                subscribers.set(ws, ms(60_000))
            },
            () => {
                // @ts-expect-error an instant in seconds is not one in milliseconds
                subscribers.set(ws, unixSecondsOf(nowUnixMs()))
            },
            // @ts-expect-error a bare number names no unit
            subscribers.dropExpired(Date.now()),
            // @ts-expect-error a duration is not the current instant
            subscribers.dropExpired(seconds(1)),
        ]
        expect(typeof typeCases).toBe('function')
    })
})
