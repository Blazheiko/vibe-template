import { describe, expect, it } from 'vitest'

import { decodeCursor, encodeCursor, onePart, takePage } from './keyset.js'

const parts = (value: readonly string[]): readonly string[] => value
const b64 = (text: string): string => Buffer.from(text, 'utf8').toString('base64url')

describe('keyset cursor', () => {
    it('round-trips its parts, microseconds and bigint ids included, as opaque text', () => {
        const key = ['2026-12-15 10:00:00.123456', '9223372036854775807']
        const cursor = encodeCursor('v1', key)
        expect(cursor).toMatch(/^v1\.[\w-]+$/)
        expect(decodeCursor(cursor, 'v1', parts)).toEqual(key)
    })

    it('keeps a part with any character, the separator of the old formats included', () => {
        const key = ['a|b:c', 'ü "quoted"']
        expect(decodeCursor(encodeCursor('v1', key), 'v1', parts)).toEqual(key)
    })

    it('hands the parts to parse and returns what it returns', () => {
        const cursor = encodeCursor('v1', ['42'])
        expect(decodeCursor(cursor, 'v1', ([id]) => (id === '42' ? 42n : null))).toBe(42n)
        expect(decodeCursor(cursor, 'v1', () => null)).toBeNull()
    })

    it.each([
        ['empty', ''],
        ['no version', b64('["1"]')],
        ['the old audit format', b64('2026-12-15 10:00:00.123456|1')],
        ['the old session format', b64('1763500000000:AbCdEfGhIjKlMnOpQrSt_-')],
        ['a bare id', '812'],
        ['an older version', `v0.${b64('["1"]')}`],
        ['a newer version', `v2.${b64('["1"]')}`],
        ['garbage', '!!!'],
        ['no payload', 'v1.'],
        ['not base64url', 'v1.a b'],
        ['padding', `v1.${Buffer.from('["1"]').toString('base64')}=`],
        ['non-canonical base64url', `v1.${b64('["1"]').slice(0, -1)}9`],
        ['cut short', encodeCursor('v1', ['12345']).slice(0, -3)],
        ['tampered', encodeCursor('v1', ['1']).replace(/.$/, 'A')],
        ['not JSON', `v1.${b64('[1')}`],
        ['not an array', `v1.${b64('"1"')}`],
        ['an empty array', `v1.${b64('[]')}`],
        ['a part that is not a string', `v1.${b64('[1]')}`],
        ['a null part', `v1.${b64('[null]')}`],
    ])('refuses %s', (_, text) => {
        expect(decodeCursor(text, 'v1', parts)).toBeNull()
    })

    it('reads a one-part key with onePart, and refuses more parts', () => {
        const id = onePart((part) => (/^\d+$/.test(part) ? BigInt(part) : null))
        expect(decodeCursor(encodeCursor('v1', ['7']), 'v1', id)).toBe(7n)
        expect(decodeCursor(encodeCursor('v1', ['7', '8']), 'v1', id)).toBeNull()
        expect(decodeCursor(encodeCursor('v1', ['x']), 'v1', id)).toBeNull()
    })

    it('refuses a version that is not vN', () => {
        expect(() => encodeCursor('1', ['x'])).toThrow()
        expect(() => encodeCursor('v1.', ['x'])).toThrow()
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
