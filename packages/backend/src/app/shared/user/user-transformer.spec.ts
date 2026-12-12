import { describe, expect, it } from 'vitest'
import type { NormalizedEmail } from '#app/shared/domain/email.js'
import type { SessionToken } from '#app/shared/domain/secrets.js'
import type { UserRow } from '#app/shared/user/user-repository.js'
import { uid } from '../../../test-support/ids.js'

import { userTransformer } from './user-transformer.js'

// Internal fields never leave the server: the password hash, the per-user session namespace
// (users.session_token, also part of the signed cookie) and the WebAuthn user handle.
const row: UserRow = {
    id: uid(7),
    name: 'Jane',
    email: 'jane@example.test' as NormalizedEmail,
    phone: null,
    password: 'hashed-password',
    sessionToken: 'abcdefghijklmnopqrstuvwx' as SessionToken,
    avatar: null,
    role: 'user',
    emailVerifiedAt: null,
    webauthnUserHandle: Buffer.alloc(32, 9),
    createdAt: new Date('2026-10-25T10:00:00.000Z'),
    updatedAt: new Date('2026-10-25T10:01:00.000Z'),
}

describe('userTransformer', () => {
    it('answers exactly the listed fields', () => {
        expect(userTransformer.serialize(row)).toEqual({
            id: '7',
            name: 'Jane',
            email: 'jane@example.test',
            phone: null,
            emailVerified: false,
            emailVerifiedAt: null,
            avatar: null,
            role: 'user',
            createdAt: '2026-10-25T10:00:00.000Z',
            updatedAt: '2026-10-25T10:01:00.000Z',
        })
    })

    it('never exposes password, sessionToken or the WebAuthn user handle', () => {
        const serialized = userTransformer.serialize(row)
        expect(serialized).not.toHaveProperty('password')
        expect(serialized).not.toHaveProperty('sessionToken')
        expect(serialized).not.toHaveProperty('webauthnUserHandle')
        const json = JSON.stringify(serialized)
        expect(json).not.toContain('abcdefghijklmnopqrstuvwx')
        expect(json).not.toContain('hashed-password')
    })

    it('a column it does not list never reaches the answer', () => {
        const withNewColumn = { ...row, internalNote: 'staff only' }
        const serialized = userTransformer.serialize(withNewColumn)
        expect(serialized).not.toHaveProperty('internalNote')
        expect(JSON.stringify(serialized)).not.toContain('staff only')
    })

    it('no snake_case dates: the one wire shape is createdAt / updatedAt', () => {
        const serialized = userTransformer.serialize(row)
        expect(serialized).not.toHaveProperty('created_at')
        expect(serialized).not.toHaveProperty('updated_at')
    })
})

describe('date format (feat-047 §4.2)', () => {
    it('sends dates as UTC ISO strings whatever the process time zone', () => {
        const serialized = userTransformer.serialize({
            ...row,
            emailVerifiedAt: new Date('2026-10-25T10:02:00.000Z'),
        })
        expect(serialized).toMatchObject({
            createdAt: '2026-10-25T10:00:00.000Z',
            updatedAt: '2026-10-25T10:01:00.000Z',
            emailVerified: true,
            emailVerifiedAt: '2026-10-25T10:02:00.000Z',
        })
    })
})
