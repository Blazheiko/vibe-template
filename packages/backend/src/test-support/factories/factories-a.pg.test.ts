import { validatePassword } from 'metautil'
import { beforeAll, expect, it } from 'vitest'

import { describeIf } from '../describe-if.js'
import { hasPg } from '../pg-test-db.js'
import { FACTORY_PASSWORD, type UserRow, createFactories } from './index.js'

// One of a pair (factories-b.pg.test.ts is the other): both files start their counters at the
// first call and write into the run's one database, so the pair proves that the file key keeps
// their users apart. factories-collisions.spec.ts covers every other pair of files by their keys.

describeIf(hasPg)('test data factories (file a)', async () => {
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

    it('inserts users with unique emails and phones, the first ones of the file', () => {
        expect(plain.email).toMatch(/^u-[0-9a-f]{12}-1@test\.local$/)
        expect(plain.phone).toBeNull()
        expect(plain.role).toBe('user')
        expect(plain.emailVerifiedAt).toBeNull()
        expect(withPhone.phone).toMatch(/^\+1555\d{6}001$/)
    })

    it('stores a password that the real check accepts', async () => {
        const user = await factories.makeUser(db)
        expect(user.password).not.toBeNull()
        expect(await validatePassword(FACTORY_PASSWORD, user.password ?? '')).toBe(true)
    })

    it('makes an admin with a verified email, as the staff CHECK requires', async () => {
        const admin = await factories.makeAdmin(db)
        expect(admin.role).toBe('admin')
        expect(admin.emailVerifiedAt).toBeInstanceOf(Date)
    })

    it('applies overrides as stored columns', async () => {
        const user = await factories.makeUser(db, { name: 'named', email: null, password: null })
        expect(user).toMatchObject({ name: 'named', email: null, password: null })
    })
})
