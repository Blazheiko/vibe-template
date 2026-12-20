import { describe, expect, it } from 'vitest'

import { decodeCursor, encodeCursor, onePart, takePage } from './keyset.js'

const parts = (value: readonly string[]): readonly string[] => value
const b64 = (text: string): string => Buffer.from(text, 'utf8').toString('base64url')

const F = 'list-a.v1'

describe('keyset cursor', () => {
    it('round-trips its parts, microseconds and bigint ids included, as opaque text', () => {
        const key = ['2026-12-15 10:00:00.123456', '9223372036854775807']
        const cursor = encodeCursor(F, key)
        expect(cursor).toMatch(/^v1\.[\w-]+$/)
        expect(decodeCursor(cursor, F, parts)).toEqual(key)
    })

    it('keeps a part with any character, the separator of the old formats included', () => {
        const key = ['a|b:c', 'ü "quoted"']
        expect(decodeCursor(encodeCursor(F, key), F, parts)).toEqual(key)
    })

    it('hands the parts to parse and returns what it returns', () => {
        const cursor = encodeCursor(F, ['42'])
        expect(decodeCursor(cursor, F, ([id]) => (id === '42' ? 42n : null))).toBe(42n)
        expect(decodeCursor(cursor, F, () => null)).toBeNull()
    })

    // Two lists keyed by one id each: the same parts, but a cursor of one never positions the other.
    it('refuses a cursor of another list, though its parts would parse', () => {
        const id = onePart((part) => (/^\d+$/.test(part) ? BigInt(part) : null))
        const ofA = encodeCursor('list-a.v1', ['7'])
        expect(decodeCursor(ofA, 'list-a.v1', id)).toBe(7n)
        expect(decodeCursor(ofA, 'list-b.v1', id)).toBeNull()
        expect(decodeCursor(encodeCursor('list-b.v1', ['7']), 'list-a.v1', id)).toBeNull()
    })

    it.each([
        ['empty', ''],
        ['no version', b64('["list-a","1"]')],
        ['the old audit format', b64('2026-12-15 10:00:00.123456|1')],
        ['the old session format', b64('1763500000000:AbCdEfGhIjKlMnOpQrSt_-')],
        ['a bare id', '812'],
        ['an older version', `v0.${b64('["list-a","1"]')}`],
        ['a newer version', encodeCursor('list-a.v2', ['1'])],
        ['no list tag', `v1.${b64('["1"]')}`],
        ['a tag and no parts', `v1.${b64('["list-a"]')}`],
        ['garbage', '!!!'],
        ['no payload', 'v1.'],
        ['not base64url', 'v1.a b'],
        ['padding', `v1.${Buffer.from('["list-a","1"]').toString('base64')}=`],
        ['non-canonical base64url', `v1.${b64('["list-a","1"]').slice(0, -1)}9`],
        ['cut short', encodeCursor(F, ['12345']).slice(0, -3)],
        ['tampered', encodeCursor(F, ['1']).replace(/.$/, 'A')],
        ['not JSON', `v1.${b64('["list-a",1')}`],
        ['not an array', `v1.${b64('"1"')}`],
        ['an empty array', `v1.${b64('[]')}`],
        ['a part that is not a string', `v1.${b64('["list-a",1]')}`],
        ['a null part', `v1.${b64('["list-a",null]')}`],
    ])('refuses %s', (_, text) => {
        expect(decodeCursor(text, F, parts)).toBeNull()
    })

    it('reads a one-part key with onePart, and refuses more parts', () => {
        const id = onePart((part) => (/^\d+$/.test(part) ? BigInt(part) : null))
        expect(decodeCursor(encodeCursor(F, ['7']), F, id)).toBe(7n)
        expect(decodeCursor(encodeCursor(F, ['7', '8']), F, id)).toBeNull()
        expect(decodeCursor(encodeCursor(F, ['x']), F, id)).toBeNull()
    })

    // Found by keyset.property.spec.ts: a cursor of no parts was made but never decoded.
    it('refuses to make a cursor without parts, which it could never read back', () => {
        expect(() => encodeCursor(F, [])).toThrow('needs at least one key part')
        expect(decodeCursor(`v1.${b64('["list-a"]')}`, F, parts)).toBeNull()
    })

    it('refuses a format that is not <list>.vN', () => {
        for (const format of ['v1', '1', 'list.1', 'list.v1.', 'List.v1', '.v1', 'list.v0']) {
            expect(() => encodeCursor(format, ['x']), format).toThrow()
            expect(() => decodeCursor('v1.x', format, parts), format).toThrow()
        }
    })
})

describe('takePage', () => {
    const rows = [5, 4, 3, 2, 1]

    it('keeps limit rows and names the key of the last when one more was read', () => {
        expect(takePage(rows.slice(0, 3), 2, (n) => `k${String(n)}`)).toEqual({
            items: [5, 4],
            next: 'k4',
        })
    })

    it('has no next key when the rows fit the page', () => {
        expect(takePage(rows.slice(0, 2), 2, String)).toEqual({ items: [5, 4], next: null })
        expect(takePage(rows.slice(0, 1), 2, String)).toEqual({ items: [5], next: null })
        expect(takePage([], 2, String)).toEqual({ items: [], next: null })
    })
})
