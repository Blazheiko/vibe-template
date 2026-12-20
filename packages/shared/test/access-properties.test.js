import { test } from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'

import { PERMISSIONS, ROLES, isStaffRole, roleHasPermission } from '../dist/access/index.js'

// Property tests of the permission check (docs/quality/invariants.md): the real
// roleHasPermission and isStaffRole over generated catalogs, against a model that is a plain set
// of (role, permission) pairs. A fixed seed keeps the runs deterministic.
const RUNS = { seed: 484, numRuns: 300 }

const catalogArb = fc.record(
    Object.fromEntries(
        ROLES.map((role) => [
            role,
            fc.record({
                permissions: fc.subarray([...PERMISSIONS]),
                assignableRoles: fc.constant([]),
            }),
        ]),
    ),
)

const pairsOf = (catalog) =>
    new Set(ROLES.flatMap((role) => catalog[role].permissions.map((p) => `${role}:${p}`)))

const withPermission = (catalog, role, permission) => ({
    ...catalog,
    [role]: { ...catalog[role], permissions: [...catalog[role].permissions, permission] },
})

test('roleHasPermission answers what the model of the catalog holds', () => {
    fc.assert(
        fc.property(catalogArb, (catalog) => {
            const model = pairsOf(catalog)
            for (const role of ROLES) {
                for (const permission of PERMISSIONS) {
                    assert.equal(
                        roleHasPermission(role, permission, catalog),
                        model.has(`${role}:${permission}`),
                    )
                }
            }
        }),
        RUNS,
    )
})

test('adding a permission to a role never takes access away', () => {
    fc.assert(
        fc.property(
            catalogArb,
            fc.constantFrom(...ROLES),
            fc.constantFrom(...PERMISSIONS),
            (catalog, role, added) => {
                const after = withPermission(catalog, role, added)
                for (const other of ROLES) {
                    for (const permission of PERMISSIONS) {
                        const before = roleHasPermission(other, permission, catalog)
                        const now = roleHasPermission(other, permission, after)
                        if (other === role && permission === added) assert.equal(now, true)
                        // Monotone, and nothing else moves: only the pair added is new.
                        else assert.equal(now, before, `${other}:${permission}`)
                    }
                    if (isStaffRole(other, catalog)) assert.equal(isStaffRole(other, after), true)
                }
                assert.equal(isStaffRole(role, after), true)
            },
        ),
        RUNS,
    )
})

test('a missing role has no permission in any catalog and is never staff', () => {
    fc.assert(
        fc.property(
            catalogArb,
            fc.constantFrom(null, undefined),
            fc.constantFrom(...PERMISSIONS),
            (catalog, role, permission) => {
                assert.equal(roleHasPermission(role, permission, catalog), false)
                assert.equal(isStaffRole(role, catalog), false)
            },
        ),
        RUNS,
    )
})
