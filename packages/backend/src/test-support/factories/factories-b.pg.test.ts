import { validatePassword } from 'metautil'
import { beforeAll, expect, it } from 'vitest'

import { describeIf } from '../describe-if.js'
import { hasPg } from '../pg-test-db.js'
import { type UserRow, createFactories } from './index.js'

// The other half of factories-a.pg.test.ts: the same first calls in the same database, and no
// unique violation, because the generated values carry this file's key.

describeIf(hasPg)('test data factories (file b)', async () => {
    const { db } = await import('#database/db.js')
    const factories = createFactories(import.meta.url)
    // No clean-up: the rows stay until the run drops its database, so whichever file of the
    // pair runs second inserts next to the first file's users.
    let plain: UserRow
    let withPhone: UserRow

    // The first two users of the file, before any test: the counters start at 1 here whatever
    // order the tests run in.
    beforeAll(async () => {
        plain = await factories.makeUser(db)
        withPhone = await factories.makeUser(db, {}, { withPhone: true })
    })

    it('inserts its first users next to those of file a', () => {
        expect(plain.email).toMatch(/^u-[0-9a-f]{12}-1@test\.local$/)
        expect(withPhone.phone).toMatch(/^\+1555\d{6}001$/)
    })

    it('hashes a plain password the caller chooses', async () => {
        const user = await factories.makeUser(db, {}, { plainPassword: 'chosen-password' })
        expect(await validatePassword('chosen-password', user.password ?? '')).toBe(true)
    })
})
