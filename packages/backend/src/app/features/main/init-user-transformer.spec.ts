import { describe, expect, it } from 'vitest'
import type { Profile } from 'shared'
import type { NormalizedEmail } from '#app/shared/domain/email.js'
import type { SessionToken } from '#app/shared/domain/secrets.js'
import type { UserRow } from '#app/shared/user/user-repository.js'
import { uid } from '../../../test-support/ids.js'

import { initUserTransformer } from './init-user-transformer.js'

const row: UserRow = {
    id: uid(7),
    // The column's value; the answer takes the name of the profile read.
    name: 'Stale name',
    email: 'ann@example.test' as NormalizedEmail,
    phone: '+380501234567',
    password: 'hashed-password',
    sessionToken: 'abcdefghijklmnopqrstuvwx' as SessionToken,
    avatar: 'avatars/7.webp',
    role: 'admin',
    emailVerifiedAt: new Date('2026-10-25T10:02:00.000Z'),
    webauthnUserHandle: Buffer.alloc(32, 9),
    createdAt: new Date('2026-10-25T10:00:00.000Z'),
    updatedAt: new Date('2026-10-25T10:01:00.000Z'),
}

const profile: Profile = {
    name: 'Ann',
    preferences: { locale: 'uk', timeZone: null, theme: 'dark', colorTheme: null, fontSize: null },
    revision: '3',
}

describe('initUserTransformer', () => {
    it('answers exactly the declared fields, name and profile from the profile read', () => {
        expect(initUserTransformer.serialize(row, profile)).toEqual({
            id: '7',
            name: 'Ann',
            email: 'ann@example.test',
            phone: '+380501234567',
            emailVerified: true,
            emailVerifiedAt: '2026-10-25T10:02:00.000Z',
            avatar: 'avatars/7.webp',
            role: 'admin',
            createdAt: '2026-10-25T10:00:00.000Z',
            updatedAt: '2026-10-25T10:01:00.000Z',
            preferences: profile.preferences,
            revision: '3',
        })
    })

    it('a column it does not list never reaches the answer', () => {
        const withNewColumn = { ...row, internalNote: 'staff only', password: 'x' }
        const serialized = initUserTransformer.serialize(withNewColumn, profile)
        expect(serialized).not.toHaveProperty('internalNote')
        expect(serialized).not.toHaveProperty('password')
        expect(serialized).not.toHaveProperty('sessionToken')
        expect(serialized).not.toHaveProperty('webauthnUserHandle')
        expect(JSON.stringify(serialized)).not.toContain('abcdefghijklmnopqrstuvwx')
    })

    it('a phone-only, unverified account: empty email, emailVerified false, null date', () => {
        const serialized = initUserTransformer.serialize(
            { ...row, email: null, emailVerifiedAt: null, avatar: null, phone: null },
            profile,
        )
        expect(serialized).toMatchObject({
            email: '',
            phone: null,
            avatar: null,
            emailVerified: false,
            emailVerifiedAt: null,
        })
    })
})
