import { type } from '@arktype/type'
import { EntityIdSchema, type EntityId } from 'shared'
import { describe, expect, it } from 'vitest'

import {
    UserId,
    OAuthAccountId,
    parseSmsChallengeId,
    toEntityId,
    type PasskeyId,
    type SmsChallengeId,
} from './ids.js'
import { webauthnCredentialRepository } from '#app/shared/auth/webauthn-credential-repository.js'
import { uid } from '../../../test-support/ids.js'

// The row id brands of ids.ts at their call sites. EntityId is branded: typecheck rejects a
// plain string, a value is an EntityId only after EntityIdSchema accepted it.
const takesId = (id: EntityId): string => id

describe('EntityId brand', () => {
    // Only a branded row id becomes an EntityId; a bare bigint may be no row id at all.
    it('toEntityId takes a row id, not any bigint', () => {
        const typeCases = (): unknown[] => [
            toEntityId(uid(7)),
            // @ts-expect-error 0n is no row id (the shared validator refuses '0')
            toEntityId(0n),
            // @ts-expect-error nor is a negative one
            toEntityId(-1n),
            // @ts-expect-error nor one past the bigint column
            toEntityId(2n ** 63n),
        ]
        expect(typeof typeCases).toBe('function')
        expect(toEntityId(uid(7))).toBe('7')
    })

    it('is produced by the schema', () => {
        const parsed = EntityIdSchema('42')
        if (parsed instanceof type.errors) throw new Error(parsed.summary)
        expect(takesId(parsed)).toBe('42')
    })

    it('is not assignable from a plain string', () => {
        // @ts-expect-error a plain string is not an EntityId
        const id: EntityId = '42'
        expect(id).toBe('42')
    })
})

// Ids of two tables do not mix up, and outside text is branded only by a constructor. The calls
// are never awaited; the file is checked by the compiler.
describe('row id brands', () => {
    it('refuses swapped ids of different tables', () => {
        const userId = uid(5)
        const passkeyId = 9n as PasskeyId
        const unlink = () => [
            webauthnCredentialRepository.rename(userId, passkeyId, 'Key'),
            // @ts-expect-error a passkey id is not a user id
            webauthnCredentialRepository.rename(passkeyId, userId, 'Key'),
        ]
        expect(typeof unlink).toBe('function')
    })

    it('refuses a plain bigint or string where a branded id is expected', () => {
        // @ts-expect-error a bigint is not a UserId before UserId.parse
        const id: UserId = 5n
        // @ts-expect-error a string is not an SMS challenge id before parseSmsChallengeId
        const challenge: SmsChallengeId = 'abc'
        expect([id, challenge]).toHaveLength(2)
    })

    // UserId.parse of '42', '007' and a missing value is covered in ids.spec.ts.
    it('brands text only through the constructors', () => {
        expect(OAuthAccountId.parse('9223372036854775808')).toBeNull()
        expect(parseSmsChallengeId('V1StGXR8_Z5jdHi6B-myT')).toBe('V1StGXR8_Z5jdHi6B-myT')
        expect(parseSmsChallengeId('x'.repeat(25))).toBeNull()
        expect(() => UserId.of('abc')).toThrow('not a row id')
        expect(toEntityId(uid(42))).toBe('42')
    })
})
