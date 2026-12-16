import { describe, expect, it } from 'vitest'

import { retryDelayMs } from './backoff.js'

const backoff = { baseMs: 1_000, maxMs: 60_000 }

describe('retryDelayMs', () => {
    it('doubles the base per attempt made, without jitter at the middle of the random range', () => {
        expect([1, 2, 3, 4].map((attempt) => retryDelayMs(attempt, backoff, () => 0.5))).toEqual([
            1_000, 2_000, 4_000, 8_000,
        ])
    })

    it('spreads the delay by ±20 %', () => {
        expect(retryDelayMs(3, backoff, () => 0)).toBe(3_200)
        expect(retryDelayMs(3, backoff, () => 1)).toBe(4_800)
    })

    it('never passes the cap, whatever the attempt and the jitter', () => {
        expect(retryDelayMs(7, backoff, () => 1)).toBe(60_000)
        expect(retryDelayMs(100, backoff, () => 0.5)).toBe(60_000)
        expect(retryDelayMs(100, backoff, () => 0)).toBe(48_000)
    })
})
