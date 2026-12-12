import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { findManualUserInserts } from './factories/source-scan.js'

// PG tests create their users with test-support/factories (createFactories(import.meta.url)):
// every PG file of a run writes into one database, and the factories keep generated values
// distinct across files. A manual insert into `users` stays only where the insert itself is the
// subject. The list only shrinks: an entry whose file no longer inserts by hand fails too. The
// target of an insert is read from the AST (source-scan.ts), so an aliased import counts.

const srcDir = fileURLToPath(new URL('../', import.meta.url))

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
    const inserting = pgTestFiles().filter(
        (file) => findManualUserInserts(file, readFileSync(join(srcDir, file), 'utf8')).length > 0,
    )

    it('happen only in the listed exceptions', () => {
        expect(inserting.filter((file) => !(file in EXCEPTIONS))).toEqual([])
    })

    it('still happen in every listed exception (the list only shrinks)', () => {
        expect(Object.keys(EXCEPTIONS).filter((file) => !inserting.includes(file))).toEqual([])
    })
})

describe('findManualUserInserts', () => {
    const lines = (text: string): number[] => findManualUserInserts('x.pg.test.ts', text)

    it('finds the users table under any local name', () => {
        expect(lines(`import { users } from '#database/schema.js'\ndb.insert(users)`)).toEqual([2])
        expect(lines(`import { users as u } from '#database/schema.js'\ndb.insert(u)`)).toEqual([2])
        expect(lines(`import * as s from '../../database/schema.js'\ndb.insert(s.users)`)).toEqual([
            2,
        ])
        expect(
            lines(`const { users: t } = await import('#database/schema.js')\ntx.insert(t)`),
        ).toEqual([2])
        expect(
            lines(`const schema = await import('#database/schema.js')\ndb.insert(schema.users)`),
        ).toEqual([2])
    })

    it('leaves other tables and other modules alone', () => {
        expect(
            lines(`import { notifications } from '#database/schema.js'\ndb.insert(notifications)`),
        ).toEqual([])
        expect(lines(`import { users } from './fixtures.js'\ndb.insert(users)`)).toEqual([])
        expect(
            lines(`import { users } from '#database/schema.js'\ndb.select().from(users)`),
        ).toEqual([])
    })
})
