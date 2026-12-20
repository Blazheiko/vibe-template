import fc from 'fast-check'
import { describe, expect, it } from 'vitest'

import { decodeCursor, encodeCursor, onePart, takePage, type KeysetPage } from './keyset.js'

// Property tests of the keyset cursor and page cut (docs/quality/invariants.md). The expected
// pages come from a model written here: the full list, cut by plain array operations. A fixed seed
// keeps the runs deterministic.
const RUNS = { seed: 484, numRuns: 300 }

const asIs = (parts: readonly string[]): readonly string[] => parts

const formatArb = fc
    .tuple(fc.stringMatching(/^[a-z][a-z0-9-]{0,39}$/), fc.integer({ min: 1, max: 9999 }))
    .map(([list, version]) => `${list}.v${String(version)}`)

// Any text, unpaired surrogates included: a part is whatever a key column holds as text.
const partsArb = fc.array(fc.string({ unit: 'binary' }), { minLength: 1, maxLength: 5 })

describe('keyset cursor (properties)', () => {
    it('decodes to the parts it was made from, as opaque base64url text', () => {
        fc.assert(
            fc.property(formatArb, partsArb, (format, parts) => {
                const cursor = encodeCursor(format, parts)
                expect(cursor).toMatch(/^v[1-9]\d*\.[\w-]+$/)
                expect(decodeCursor(cursor, format, asIs)).toEqual(parts)
            }),
            RUNS,
        )
    })

    it('a key of no parts is refused when made, since it would never decode', () => {
        fc.assert(
            fc.property(formatArb, (format) => {
                expect(() => encodeCursor(format, [])).toThrow('needs at least one key part')
            }),
            { ...RUNS, numRuns: 50 },
        )
    })

    it('a cursor of another list or version never decodes', () => {
        fc.assert(
            fc.property(formatArb, formatArb, partsArb, (made, read, parts) => {
                fc.pre(made !== read)
                expect(decodeCursor(encodeCursor(made, parts), read, asIs)).toBeNull()
            }),
            RUNS,
        )
    })

    it('any text decodes to null or to parts, never throws', () => {
        const textArb = fc.oneof(
            fc.string({ unit: 'binary' }),
            fc.string({ unit: fc.constantFrom(...'v1.-_AZaz09='.split('')) }),
            // A real cursor with one character changed, cut or extended.
            fc.tuple(partsArb, fc.nat(), fc.string({ maxLength: 2 })).map(([parts, at, junk]) => {
                const cursor = encodeCursor('list-a.v1', parts)
                const i = at % cursor.length
                return cursor.slice(0, i) + junk + cursor.slice(i + 1)
            }),
        )
        fc.assert(
            fc.property(textArb, (text) => {
                const parts = decodeCursor(text, 'list-a.v1', asIs)
                // Whatever decodes is the cursor of those parts, byte for byte (so not empty).
                expect(parts === null ? text : encodeCursor('list-a.v1', parts)).toBe(text)
            }),
            { ...RUNS, numRuns: 1000 },
        )
    })
})

describe('keyset pages (properties)', () => {
    const FORMAT = 'items.v1'
    const id = onePart((part) => (/^[1-9]\d*$/.test(part) ? BigInt(part) : null))

    /** The model of a list read newest first: ids descending, `after` excluded, `limit` rows. */
    const query = (ids: readonly bigint[], after: bigint | null, limit: number): bigint[] =>
        ids.filter((value) => after === null || value < after).slice(0, limit)

    it('pages a list in order, with no row twice and none lost', () => {
        fc.assert(
            fc.property(
                fc.uniqueArray(fc.bigInt({ min: 1n, max: 2n ** 63n - 1n }), { maxLength: 60 }),
                fc.integer({ min: 1, max: 25 }),
                (unsorted, limit) => {
                    const ids = [...unsorted].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0))
                    const seen: bigint[] = []
                    let cursor: string | null = null
                    let pages = 0
                    do {
                        const after: bigint | null =
                            cursor === null ? null : decodeCursor(cursor, FORMAT, id)
                        // A cursor this list gave out always decodes.
                        expect(cursor !== null && after === null).toBe(false)
                        const page: KeysetPage<bigint, bigint> = takePage(
                            query(ids, after, limit + 1),
                            limit,
                            (row) => row,
                        )
                        expect(page.items.length).toBeLessThanOrEqual(limit)
                        seen.push(...page.items)
                        cursor =
                            page.next === null ? null : encodeCursor(FORMAT, [String(page.next)])
                        pages += 1
                        expect(pages).toBeLessThanOrEqual(ids.length + 1)
                    } while (cursor !== null)
                    expect(seen).toEqual(ids)
                    // No empty page after the last: a list of n rows takes ceil(n / limit) pages.
                    expect(pages).toBe(Math.max(1, Math.ceil(ids.length / limit)))
                },
            ),
            RUNS,
        )
    })
})
