import { describe, expect, it } from 'vitest'
import { ms, nowUnixMs, seconds } from 'shared/brand'

import { msArg, secondsArg, setIfAbsentWithTtlMs, setWithTtlSeconds } from './redis-ttl.js'

// The compiler keeps the units of time apart where they reach Redis. The calls behind `() =>`
// never run.

type SetClient = Parameters<typeof setWithTtlSeconds>[0]

describe('Redis TTL helpers take the unit of their command', () => {
    it('EX takes Seconds, PX takes Milliseconds', () => {
        const client = {} as SetClient
        const typeCases = (): unknown[] => [
            setWithTtlSeconds(client, 'k', 'v', seconds(60)),
            setIfAbsentWithTtlMs(client, 'k', 'v', ms(60_000)),
            // @ts-expect-error milliseconds do not reach an EX expiry
            setWithTtlSeconds(client, 'k', 'v', ms(60_000)),
            // @ts-expect-error seconds do not reach a PX expiry
            setIfAbsentWithTtlMs(client, 'k', 'v', seconds(60)),
            // @ts-expect-error a bare number names no unit
            setWithTtlSeconds(client, 'k', 'v', 60),
        ]
        expect(typeof typeCases).toBe('function')
    })

    it('a Lua ARGV names its unit too', () => {
        const typeCases = (): unknown[] => [
            secondsArg(seconds(1)),
            msArg(ms(1)),
            // @ts-expect-error milliseconds are not seconds
            secondsArg(ms(1)),
            // @ts-expect-error seconds are not milliseconds
            msArg(seconds(1)),
            // @ts-expect-error an instant is not a duration
            msArg(nowUnixMs()),
        ]
        expect(typeof typeCases).toBe('function')
        expect([secondsArg(seconds(2)), msArg(ms(1_500))]).toEqual(['2', '1500'])
    })
})
