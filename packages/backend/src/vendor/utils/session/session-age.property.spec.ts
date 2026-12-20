import fc from 'fast-check'
import { describe, expect, it } from 'vitest'

import sessionConfig from '#config/session.js'
import { isPastMaxAge } from './session-age.js'

// Property tests of the session lifetime (docs/quality/invariants.md) against a model over
// whole milliseconds: a session ends SESSION_MAX_AGE_DAYS after its createdAt to the millisecond
// (the edge itself included), and a createdAt more than the clock skew ahead proves nothing. A
// fixed seed keeps the runs deterministic.
const RUNS = { seed: 484, numRuns: 500 }

const DAY = 24 * 60 * 60_000
const SKEW = 5 * 60_000

describe('session max age (properties)', () => {
    const maxAge = sessionConfig.maxAgeDays * DAY

    it('a session is past its age exactly from createdAt + max age, or from a future createdAt', () => {
        fc.assert(
            fc.property(
                fc.integer({ min: Date.UTC(2000, 0, 1), max: Date.UTC(2100, 0, 1) }),
                // Around both edges, and anywhere between.
                fc.oneof(
                    fc.integer({ min: -SKEW - 2, max: -SKEW + 2 }),
                    fc.integer({ min: maxAge - 2, max: maxAge + 2 }),
                    fc.integer({ min: -2 * DAY, max: maxAge + 2 * DAY }),
                ),
                (created, age) => {
                    const now = created + age
                    const expected = age < -SKEW || age >= maxAge
                    expect(isPastMaxAge(new Date(created).toISOString(), now)).toBe(expected)
                },
            ),
            RUNS,
        )
    })

    it('a createdAt that is not a parsable date string ends the session', () => {
        fc.assert(
            fc.property(
                fc.oneof(
                    fc.string().filter((text) => Number.isNaN(Date.parse(text))),
                    fc.integer(),
                    fc.constantFrom(null, undefined, {}, []),
                ),
                (createdAt) => {
                    expect(isPastMaxAge(createdAt, Date.UTC(2030, 0, 1))).toBe(true)
                },
            ),
            RUNS,
        )
    })
})
