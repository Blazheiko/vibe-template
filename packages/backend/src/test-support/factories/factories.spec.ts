import { describe, expect, it } from 'vitest'

import { PHONE_SEQUENCE_LIMIT, createFactories } from './index.js'

// The generated values without a database: a key per file (and salt), one sequence per key.

describe('createFactories', () => {
    it('continues one sequence across two instances of the same file', () => {
        const first = createFactories(import.meta.url)
        const second = createFactories(import.meta.url)
        const emails = [first.nextEmail(), second.nextEmail(), first.nextEmail()]
        const phones = [second.nextPhone(), first.nextPhone()]

        expect(new Set(emails).size).toBe(3)
        expect(new Set(phones).size).toBe(2)
    })

    it('keeps a salted instance apart from the plain one', () => {
        const plain = createFactories(import.meta.url)
        const salted = createFactories(import.meta.url, { salt: 'other' })

        expect(plain.nextEmail().split('-')[1]).not.toBe(salted.nextEmail().split('-')[1])
        expect(salted.nextEmail()).toMatch(/-2@test\.local$/)
    })

    it(`numbers the phones 001 to ${String(PHONE_SEQUENCE_LIMIT)}, three digits, then refuses`, () => {
        const factories = createFactories(import.meta.url, { salt: 'phones' })
        const phones = Array.from({ length: PHONE_SEQUENCE_LIMIT }, () => factories.nextPhone())

        expect(phones[0]).toMatch(/^\+1555\d{6}001$/)
        expect(phones.at(-1)).toMatch(/^\+1555\d{6}999$/)
        expect(phones.every((phone) => phone.length === phones[0]?.length)).toBe(true)
        expect(() => factories.nextPhone()).toThrow(/more than 999 phones/)
    })
})
