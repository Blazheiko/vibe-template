import { test } from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { type } from '@arktype/type'

import {
    addMs,
    diffMs,
    isValidEntityId,
    toMs,
    toSecondsCeil,
    toSecondsFloor,
    unixSecondsOf,
} from '../dist/brand/index.js'
import { EntityIdSchema, EntityIdStringSchema } from '../dist/brands/index.js'

// Property tests of the id parsers and the units of time (docs/quality/invariants.md). The
// expected answer comes from a model written here with BigInt and plain arithmetic, not from the
// pattern and the string comparison the product uses. A fixed seed keeps the runs deterministic.
const RUNS = { seed: 484, numRuns: 500 }

const BIGINT_MAX = 2n ** 63n - 1n
const DIGITS = new Set('0123456789')

/** The model of a row id: decimal digits without a leading zero, 1 … 2^63 − 1. */
const isRowIdModel = (text) =>
    text.length > 0 &&
    [...text].every((char) => DIGITS.has(char)) &&
    text[0] !== '0' &&
    BigInt(text) <= BIGINT_MAX

/** Strings near the shape of an id, and any other text. */
const idTextArb = fc.oneof(
    fc.string({ unit: 'binary' }),
    fc.stringMatching(/^[0-9]{1,22}$/),
    fc.bigInt({ min: -(2n ** 70n), max: 2n ** 70n }).map(String),
    fc.bigInt({ min: BIGINT_MAX - 1000n, max: BIGINT_MAX + 1000n }).map(String),
    fc.constantFrom(
        '0',
        '00',
        '1',
        ' 1',
        '1 ',
        '+1',
        '1e3',
        '١٢',
        '9223372036854775807',
        '9223372036854775808',
    ),
)

test('isValidEntityId accepts exactly the canonical ids of the model and never throws', () => {
    fc.assert(
        fc.property(idTextArb, (text) => {
            assert.equal(isValidEntityId(text), isRowIdModel(text))
        }),
        RUNS,
    )
})

test('EntityIdSchema accepts an id as it is or answers its errors, never throws', () => {
    fc.assert(
        fc.property(idTextArb, (text) => {
            for (const schema of [EntityIdSchema, EntityIdStringSchema]) {
                const out = schema(text)
                if (isRowIdModel(text)) assert.equal(out, text)
                else {
                    assert.ok(out instanceof type.errors, text)
                    assert.equal(typeof out.summary, 'string')
                }
            }
        }),
        RUNS,
    )
})

test('a duration in seconds rounded up never ends before the milliseconds, by less than 1 s', () => {
    fc.assert(
        fc.property(fc.integer({ min: 0, max: 10 ** 13 }), (duration) => {
            const up = toSecondsCeil(duration)
            const down = toSecondsFloor(duration)
            assert.ok(Number.isInteger(up) && Number.isInteger(down))
            assert.ok(toMs(up) >= duration && toMs(up) - duration < 1000, String(duration))
            assert.ok(toMs(down) <= duration && duration - toMs(down) < 1000, String(duration))
            assert.equal(up - down, duration % 1000 === 0 ? 0 : 1)
        }),
        RUNS,
    )
})

test('an instant in whole seconds is never in the future of the instant', () => {
    fc.assert(
        fc.property(fc.integer({ min: 0, max: 4_102_444_800_000 }), (instant) => {
            const at = unixSecondsOf(instant)
            assert.ok(at * 1000 <= instant && instant - at * 1000 < 1000)
        }),
        RUNS,
    )
})

test('diffMs undoes addMs', () => {
    fc.assert(
        fc.property(
            fc.integer({ min: 0, max: 4_102_444_800_000 }),
            fc.integer({ min: -(10 ** 12), max: 10 ** 12 }),
            (at, delta) => {
                assert.equal(diffMs(addMs(at, delta), at), delta)
            },
        ),
        RUNS,
    )
})
