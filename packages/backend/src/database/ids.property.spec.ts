import fc from 'fast-check'
import { describe, expect, it } from 'vitest'

import { NotificationId, UserId } from './ids.js'
import { parseSmsChallengeId } from '#app/shared/domain/ids.js'

// Property tests of the row id constructors (docs/quality/invariants.md): text from a request is
// either an id or refused with null, never an exception, and the answer is the one of a model
// written here with BigInt. A fixed seed keeps the runs deterministic.
const RUNS = { seed: 484, numRuns: 500 }

const BIGINT_MAX = 2n ** 63n - 1n

/** The model: decimal digits without a leading zero, 1 … 2^63 − 1. */
const rowIdOf = (text: string): bigint | null => {
    if (text === '' || text.startsWith('0')) return null
    for (const char of text) if (char < '0' || char > '9') return null
    const value = BigInt(text)
    return value <= BIGINT_MAX ? value : null
}

const textArb = fc.oneof(
    fc.string({ unit: 'binary' }),
    fc.stringMatching(/^[0-9]{1,22}$/),
    fc.bigInt({ min: -(2n ** 70n), max: 2n ** 70n }).map(String),
    fc.bigInt({ min: BIGINT_MAX - 1000n, max: BIGINT_MAX + 1000n }).map(String),
)

describe('row ids (properties)', () => {
    it('parse answers the id of the model or null for any text, never throws', () => {
        fc.assert(
            fc.property(textArb, (text) => {
                const expected = rowIdOf(text)
                for (const kind of [UserId, NotificationId]) {
                    const id = kind.parse(text)
                    expect(id).toBe(expected)
                    // An accepted id writes back as the same text: one canonical form per id.
                    expect(id === null ? text : String(id)).toBe(text)
                }
            }),
            RUNS,
        )
    })

    it('of throws exactly where parse refuses', () => {
        fc.assert(
            fc.property(textArb, (text) => {
                const expected = rowIdOf(text)
                let made: bigint | string
                try {
                    made = UserId.of(text)
                } catch (error) {
                    made = error instanceof Error ? error.message : 'thrown'
                }
                expect(made).toBe(expected ?? 'UserId.of: not a row id')
            }),
            RUNS,
        )
    })

    it('an SMS challenge id is 1 to 24 base64url characters, anything else is null', () => {
        const ALPHABET = new Set(
            'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-'.split(''),
        )
        const arb = fc.oneof(
            fc.string({ unit: 'binary', maxLength: 30 }),
            fc.string({ unit: fc.constantFrom(...ALPHABET), maxLength: 30 }),
        )
        fc.assert(
            fc.property(arb, (text) => {
                const expected =
                    text.length >= 1 &&
                    text.length <= 24 &&
                    Array.from(text).every((char) => ALPHABET.has(char))
                expect(parseSmsChallengeId(text)).toBe(expected ? text : null)
            }),
            RUNS,
        )
    })
})
