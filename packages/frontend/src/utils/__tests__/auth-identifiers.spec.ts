import { describe, expect, it } from 'vitest'
import { classifyIdentifier, isInternationalPhone } from '../auth-identifiers'

// feat-352 (Р2): one field decides between an email and a phone.
describe('classifyIdentifier', () => {
    it.each([
        ['jane@example.com', 'email'],
        ['  jane@example.com  ', 'email'],
        ['a+123456@x.io', 'email'],
        ['+380 (67) 123-45-67', 'phone'],
        ['+380671234567', 'phone'],
        ['0671234567', 'phone'],
        ['067 123 45 67', 'phone'],
        ['abc 1234567 xyz', 'invalid'],
        ['', 'invalid'],
        ['   ', 'invalid'],
        ['abc', 'invalid'],
        ['12', 'invalid'],
        ['+12345', 'invalid'],
        ['jane@', 'invalid'],
    ] as const)('%j is %s', (value, kind) => {
        expect(classifyIdentifier(value)).toBe(kind)
    })
})

describe('isInternationalPhone', () => {
    it.each([
        ['+380671234567', true],
        ['  +1 415 555 0123', true],
        ['0671234567', false],
        ['380671234567', false],
    ] as const)('%j: %s', (value, expected) => {
        expect(isInternationalPhone(value)).toBe(expected)
    })
})
