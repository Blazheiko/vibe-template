import fc from 'fast-check'
import { describe, expect, it } from 'vitest'

import {
    SESSION_CURSOR_FORMAT,
    isAfter,
    sessionPositionOf,
    sessionPositionParts,
    type IndexPosition,
} from './session-page-cursor.js'
import { decodeCursor, encodeCursor } from '#vendor/utils/db/keyset.js'

// Property tests of the session list cursor (docs/quality/invariants.md): a position survives the
// cursor, and isAfter is the order of a model sort (createdAt desc, then publicId desc, as Redis
// orders equal scores). A fixed seed keeps the runs deterministic.
const RUNS = { seed: 484, numRuns: 300 }

const publicIdArb = fc.string({
    unit: fc.constantFrom(
        ...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-'.split(''),
    ),
    minLength: 22,
    maxLength: 22,
})
const positionArb: fc.Arbitrary<IndexPosition> = fc.record({
    // Small and large instants, so equal createdAt values occur too.
    createdAtMs: fc.oneof(fc.integer({ min: 0, max: 3 }), fc.maxSafeNat()),
    publicId: publicIdArb,
})

/** The model order: newest first, then the greater public id first. */
const compare = (a: IndexPosition, b: IndexPosition): number => {
    if (a.createdAtMs !== b.createdAtMs) return b.createdAtMs - a.createdAtMs
    return a.publicId < b.publicId ? 1 : a.publicId > b.publicId ? -1 : 0
}

describe('session page cursor (properties)', () => {
    it('a position decodes from its cursor unchanged', () => {
        fc.assert(
            fc.property(positionArb, (position) => {
                const cursor = encodeCursor(SESSION_CURSOR_FORMAT, sessionPositionParts(position))
                expect(decodeCursor(cursor, SESSION_CURSOR_FORMAT, sessionPositionOf)).toEqual(
                    position,
                )
            }),
            RUNS,
        )
    })

    it('isAfter is the strict order of the model sort', () => {
        fc.assert(
            fc.property(positionArb, positionArb, (a, b) => {
                expect(isAfter(a, b)).toBe(compare(a, b) > 0)
                // Strict: never both ways, never a position after itself.
                expect(isAfter(a, b) && isAfter(b, a)).toBe(false)
                expect(isAfter(a, a)).toBe(false)
            }),
            RUNS,
        )
    })
})
