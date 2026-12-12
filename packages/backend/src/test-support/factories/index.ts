import { hashPassword } from 'metautil'
import type { DbExecutor } from '#database/transaction.js'
import type { NormalizedEmail } from '#app/shared/domain/email.js'
import { users } from '#database/schema.js'

import { emailKeyOf, phonePrefixOf, relativeTestPath } from './file-key.js'

// Test data for PostgreSQL suites. Every PG test file of a run writes into one throwaway
// database (test-support/pg-global-setup.ts), so generated unique values carry a key of the
// file they come from plus a counter: deterministic, and distinct across files.

/** The password of every factory user that does not set its own. */
export const FACTORY_PASSWORD = 'factory-password'

/**
 * metautil's scrypt hash of FACTORY_PASSWORD, computed once: validatePassword reads the scrypt
 * parameters from the hash, so a sign-in with FACTORY_PASSWORD goes through the real check
 * without each factory call paying for a scrypt.
 */
export const FACTORY_PASSWORD_HASH =
    '$scrypt$N=32768,r=8,p=1,maxmem=67108864$CJZ7TFB5SulivdVs9jnJU4xP6IQ4uxK5GhgI+nl1gNQ$rqXZ8xZ8SuOqn0ARAigXM1dmp3CqNfcxu8Icl+SqBFHnZNzm2GhyOXLF8D8QtkMniao6UtraKelYuyxsI9hU5Q'

export type UserRow = typeof users.$inferSelect
type UserInsert = typeof users.$inferInsert

export interface UserOptions {
    /** Hashed and stored as the password; `overrides.password` stores a value as it is. */
    plainPassword?: string
    /** Gives the user a generated unique phone (no phone by default). */
    withPhone?: boolean
}

export interface Factories {
    /** The next unique email of this file: `u-<file key>-<n>@test.local`. */
    nextEmail(): NormalizedEmail
    /**
     * The next unique phone of this file: `+1555<6-digit file prefix><3-digit n>`. Unique in
     * the test database, not a number libphonenumber accepts: pass a real-looking number to
     * flows that parse the phone.
     */
    nextPhone(): string
    /**
     * Inserts a user and returns the row. Defaults: a generated name and email, no phone,
     * FACTORY_PASSWORD, role `user`, unverified email. `overrides` are columns as stored.
     */
    makeUser(
        db: Pick<DbExecutor, 'insert'>,
        overrides?: Partial<UserInsert>,
        options?: UserOptions,
    ): Promise<UserRow>
    /** makeUser with role `admin` and a verified email (CHECK users_staff_role_verified_email). */
    makeAdmin(
        db: Pick<DbExecutor, 'insert'>,
        overrides?: Partial<UserInsert>,
        options?: UserOptions,
    ): Promise<UserRow>
}

const PHONE_SEQUENCE_LIMIT = 1000

/**
 * The factories of one test file: `createFactories(import.meta.url)`. `salt` changes the file
 * key when two files collide (factories-collisions.spec.ts says which).
 */
export function createFactories(fileUrl: string, options: { salt?: string } = {}): Factories {
    const relativePath = relativeTestPath(fileUrl)
    const emailKey = emailKeyOf(relativePath, options.salt)
    const phonePrefix = phonePrefixOf(relativePath, options.salt)
    let emailCount = 0
    let phoneCount = 0
    let userCount = 0

    const nextEmail = (): NormalizedEmail => {
        emailCount += 1
        return `u-${emailKey}-${String(emailCount)}@test.local` as NormalizedEmail
    }

    const nextPhone = (): string => {
        if (phoneCount >= PHONE_SEQUENCE_LIMIT) {
            throw new Error(
                `createFactories: more than ${String(PHONE_SEQUENCE_LIMIT)} phones in ${relativePath}`,
            )
        }
        phoneCount += 1
        return `+1555${phonePrefix}${String(phoneCount).padStart(3, '0')}`
    }

    const makeUser: Factories['makeUser'] = async (db, overrides = {}, userOptions = {}) => {
        userCount += 1
        const password =
            userOptions.plainPassword !== undefined
                ? await hashPassword(userOptions.plainPassword)
                : FACTORY_PASSWORD_HASH
        const [row] = await db
            .insert(users)
            .values({
                name: `user-${emailKey}-${String(userCount)}`,
                email: nextEmail(),
                password,
                ...(userOptions.withPhone === true ? { phone: nextPhone() } : {}),
                ...overrides,
            })
            .returning()
        if (row === undefined) throw new Error('createFactories: user not inserted')
        return row
    }

    const makeAdmin: Factories['makeAdmin'] = (db, overrides = {}, userOptions = {}) =>
        makeUser(db, { role: 'admin', emailVerifiedAt: new Date(), ...overrides }, userOptions)

    return { nextEmail, nextPhone, makeUser, makeAdmin }
}
