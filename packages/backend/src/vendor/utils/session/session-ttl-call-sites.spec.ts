import { describe, expect, it } from 'vitest'
import { ms, seconds } from 'shared/brand'

import {
    getAndRenewTtlSeconds,
    msArg,
    secondsArg,
    setIfAbsentWithTtlMs,
    setIfAbsentWithTtlSeconds,
    setWithTtlSeconds,
} from '#vendor/utils/redis/redis-ttl.js'
import type { storedSessionTtl as StoredSessionTtl } from './session-ttl.js'

// The calls behind `() =>` never run; the compiler checks the cases.

type SetClient = Parameters<typeof setWithTtlSeconds>[0]

// The session layer keeps its TTL in Seconds up to the Redis call.
describe('the session TTL reaches Redis as Seconds', () => {
    it('storedSessionTtl is Seconds, and only an EX helper takes it', () => {
        const client = {} as SetClient & Parameters<typeof getAndRenewTtlSeconds>[0]
        const ttl = (() => seconds(60)) as typeof StoredSessionTtl
        const typeCases = (): unknown[] => [
            setWithTtlSeconds(client, 'k', 'v', ttl('anon_session')),
            setIfAbsentWithTtlSeconds(client, 'k', 'v', ttl('token')),
            getAndRenewTtlSeconds(client, 'k', ttl('token')),
            secondsArg(ttl('token')),
            // @ts-expect-error a session TTL in seconds does not reach a PX expiry
            setIfAbsentWithTtlMs(client, 'k', 'v', ttl('token')),
            // @ts-expect-error nor a Lua ARGV in milliseconds
            msArg(ttl('token')),
            // @ts-expect-error milliseconds do not renew an EX expiry
            getAndRenewTtlSeconds(client, 'k', ms(60_000)),
            // @ts-expect-error milliseconds do not reach SET … EX … NX
            setIfAbsentWithTtlSeconds(client, 'k', 'v', ms(60_000)),
        ]
        expect(typeof typeCases).toBe('function')
    })
})
