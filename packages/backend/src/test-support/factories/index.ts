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
     * The next unique phone of this file: `+1555<6-digit file prefix><n from 001 to 999>`. Unique in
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

/** The last phone number of a file: the suffix has three digits, 001 to 999. */
export const PHONE_SEQUENCE_LIMIT = 999

interface Counters {
    email: number
    phone: number
    user: number
}

// The counters of each file key (path + salt), shared by every createFactories call of that key:
// two instances in one file continue one sequence instead of both starting at 1.
const countersByKey = new Map<string, Counters>()

const countersOf = (key: string): Counters => {
    let counters = countersByKey.get(key)
    if (counters === undefined) {
        counters = { email: 0, phone: 0, user: 0 }
        countersByKey.set(key, counters)
    }
    return counters
}

/**
 * The factories of one test file: `createFactories(import.meta.url)`. `salt` changes the file
 * key when two files collide (factories-collisions.spec.ts says which).
 */
export function createFactories(fileUrl: string, options: { salt?: string } = {}): Factories {
    const relativePath = relativeTestPath(fileUrl)
    const emailKey = emailKeyOf(relativePath, options.salt)
    const phonePrefix = phonePrefixOf(relativePath, options.salt)
    const counters = countersOf(`${relativePath}#${options.salt ?? ''}`)

    const nextEmail = (): NormalizedEmail => {
        counters.email += 1
        return `u-${emailKey}-${String(counters.email)}@test.local` as NormalizedEmail
    }

    const nextPhone = (): string => {
        if (counters.phone >= PHONE_SEQUENCE_LIMIT) {
            throw new Error(
                `createFactories: more than ${String(PHONE_SEQUENCE_LIMIT)} phones in ${relativePath}`,
            )
        }
        counters.phone += 1
        return `+1555${phonePrefix}${String(counters.phone).padStart(3, '0')}`
    }

    const makeUser: Factories['makeUser'] = async (db, overrides = {}, userOptions = {}) => {
        counters.user += 1
        const password =
            userOptions.plainPassword !== undefined
                ? await hashPassword(userOptions.plainPassword)
                : FACTORY_PASSWORD_HASH
        const [row] = await db
            .insert(users)
            .values({
                name: `user-${emailKey}-${String(counters.user)}`,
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
