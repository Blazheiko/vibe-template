import { describe, expect, expectTypeOf, it } from 'vitest'

import {
    defineRowId,
    NotificationId,
    PushSubscriptionId,
    toEntityId,
    UserId,
    type RowId,
    type RowIdOf,
} from './ids.js'

// feat-161 (review 2026-11-10): an id PostgreSQL cannot hold used to reach the query and come back
// as a 500. feat-262: '0' and a leading zero are not ids either. The constructors of the
// branded ids replaced parseEntityId; they share one check, so every one refuses the same text.
describe.each([
    ['UserId.parse', UserId.parse],
    ['PushSubscriptionId.parse', PushSubscriptionId.parse],
    ['NotificationId.parse', NotificationId.parse],
])('%s', (_name, parse) => {
    it.each([
        ['1', 1n],
        ['42', 42n],
        ['9223372036854775807', 9223372036854775807n],
    ])('reads %s', (raw, expected) => {
        expect(parse(raw)).toBe(expected)
    })

    it.each([
        ['one more than bigint holds', '9223372036854775808'],
        ['thirty digits', '1'.repeat(30)],
        ['a negative number', '-5'],
        ['hexadecimal', '0x10'],
        ['a fraction', '1.5'],
        ['an exponent', '1e3'],
        ['spaces', ' 12 '],
        ['a leading space', ' 1'],
        ['a trailing space', '1 '],
        ['blanks', '  '],
        ['zero', '0'],
        ['a leading zero', '007'],
        ['letters', 'abc'],
        ['an empty string', ''],
    ])('refuses %s', (_label, raw) => {
        expect(parse(raw)).toBeNull()
    })

    it('refuses a missing value', () => {
        expect(parse(undefined)).toBeNull()
        expect(parse(null)).toBeNull()
    })
})

// One declaration gives the brand and its constructors (database/ids.ts, `defineRowId`).
describe('defineRowId', () => {
    const NoteId = defineRowId('NoteId')
    type NoteId = RowIdOf<typeof NoteId>

    it('of: an id the app wrote itself, as text or a bigint', () => {
        expect(NoteId.of('42')).toBe(42n)
        expect(NoteId.of(42n)).toBe(42n)
        expect(UserId.of('7')).toBe(7n)
    })

    it.each(['0', '007', '9223372036854775808', 'abc'])(
        'of: throws for %j, naming the brand',
        (raw) => {
            expect(() => NoteId.of(raw)).toThrow('NoteId.of: not a row id')
        },
    )

    it('of: throws for a bigint outside a row id', () => {
        expect(() => NoteId.of(0n)).toThrow('NoteId.of: not a row id')
        expect(() => NoteId.of(-1n)).toThrow('NoteId.of: not a row id')
    })

    it('gives each declaration its own brand; a bare bigint is no row id', () => {
        const note = NoteId.of('1')
        const user = UserId.of('1')
        expectTypeOf(note).toEqualTypeOf<NoteId>()
        expectTypeOf(note).not.toEqualTypeOf<UserId>()
        expectTypeOf<NoteId>().toExtend<RowId>()
        expectTypeOf<bigint>().not.toExtend<RowId>()
        // @ts-expect-error the id of another table
        const mixed: NoteId = user
        // @ts-expect-error a bare bigint is not an id
        const bare: UserId = 1n
        expect([mixed, bare]).toHaveLength(2)
        expect(toEntityId(note)).toBe('1')
    })
})
