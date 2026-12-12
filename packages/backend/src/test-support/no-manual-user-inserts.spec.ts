import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// PG tests create their users with test-support/factories (createFactories(import.meta.url)):
// every PG file of a run writes into one database, and the factories keep generated values
// distinct across files. A manual insert into `users` stays only where the insert itself is the
// subject. The list only shrinks: an entry whose file no longer inserts by hand fails too.

const srcDir = fileURLToPath(new URL('../', import.meta.url))
const MANUAL_USER_INSERT = /\.insert\(\s*(?:schema\.)?users\s*\)/

/** File (relative to src/) → why it inserts users by hand. */
const EXCEPTIONS: Readonly<Record<string, string>> = {
    'database/users-role-schema.pg.test.ts':
        'tests the users_staff_role_verified_email CHECK itself, with rows the factories would not make',
    'vendor/utils/errors/scrub-error.pg.test.ts':
        'an intended unique violation; a vendor/ spec does not reach app/ through the factories',
}

const pgTestFiles = (): string[] =>
    readdirSync(srcDir, { recursive: true, encoding: 'utf8' })
        .filter((file) => file.endsWith('.pg.test.ts'))
        .map((file) => file.split('\\').join('/'))
        .sort()

describe('manual inserts into users in PG tests', () => {
    const inserting = pgTestFiles().filter((file) =>
        MANUAL_USER_INSERT.test(readFileSync(join(srcDir, file), 'utf8')),
    )

    it('happen only in the listed exceptions', () => {
        expect(inserting.filter((file) => !(file in EXCEPTIONS))).toEqual([])
    })

    it('still happen in every listed exception (the list only shrinks)', () => {
        expect(Object.keys(EXCEPTIONS).filter((file) => !inserting.includes(file))).toEqual([])
    })
})
