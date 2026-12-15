import { describe, expect, it } from 'vitest'

import { decodeKey, parseKeyList } from './key-list.js'

const b64 = (byte: number, size = 32): string => Buffer.alloc(size, byte).toString('base64')

describe('parseKeyList', () => {
    it('reads the keys in order, the first one first', () => {
        const parsed = parseKeyList('SOME_KEYS', ` k2:${b64(2)} , k1:${b64(1)} `)
        expect(parsed.error).toBeNull()
        expect(parsed.keys.map((key) => key.id)).toEqual(['k2', 'k1'])
        expect(parsed.keys[0]?.key.equals(Buffer.alloc(32, 2))).toBe(true)
    })

    it('names the variable in every problem', () => {
        expect(parseKeyList('SOME_KEYS', b64(1)).error).toMatch(/^SOME_KEYS: .*<keyId>:<base64>/)
        expect(parseKeyList('SOME_KEYS', `bad id:${b64(1)}`).error).toMatch(/^SOME_KEYS: /)
        expect(parseKeyList('SOME_KEYS', `k1:${b64(1, 16)}`).error).toMatch(/32 bytes/)
        expect(parseKeyList('SOME_KEYS', 'k1:not*base64').error).toMatch(/32 bytes/)
        expect(parseKeyList('SOME_KEYS', `k1:${b64(1)},k1:${b64(2)}`).error).toMatch(/repeated/)
        expect(parseKeyList('SOME_KEYS', `${'a'.repeat(17)}:${b64(1)}`).error).toMatch(/16/)
    })
})

describe('decodeKey', () => {
    it('takes exactly 32 bytes of canonical base64', () => {
        expect(decodeKey(b64(7))?.equals(Buffer.alloc(32, 7))).toBe(true)
        expect(decodeKey(b64(7, 31))).toBeNull()
        expect(decodeKey(b64(7).slice(0, -1))).toBeNull()
        expect(decodeKey('')).toBeNull()
    })
})
