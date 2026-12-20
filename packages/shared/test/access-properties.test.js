import { test } from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'

import {
    PERMISSIONS,
    ROLE_DEFINITIONS,
    ROLES,
    isStaffRole,
    roleHasPermission,
} from '../dist/access/index.js'
// Internal module, not in package.json `exports`: the catalog is an argument only here.
import { catalogIsStaffRole, catalogRoleHasPermission } from '../dist/access/catalog-policy.js'

// Property tests of the permission check (docs/quality/invariants.md): the logic behind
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
                        catalogRoleHasPermission(catalog, role, permission),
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
                        const before = catalogRoleHasPermission(catalog, other, permission)
                        const now = catalogRoleHasPermission(after, other, permission)
                        if (other === role && permission === added) assert.equal(now, true)
                        // Monotone, and nothing else moves: only the pair added is new.
                        else assert.equal(now, before, `${other}:${permission}`)
                    }
                    if (catalogIsStaffRole(catalog, other))
                        assert.equal(catalogIsStaffRole(after, other), true)
                }
                assert.equal(catalogIsStaffRole(after, role), true)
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
                assert.equal(catalogRoleHasPermission(catalog, role, permission), false)
                assert.equal(catalogIsStaffRole(catalog, role), false)
            },
        ),
        RUNS,
    )
})

test('the public checks are the catalog logic over ROLE_DEFINITIONS and take no catalog', () => {
    assert.equal(roleHasPermission.length, 2)
    assert.equal(isStaffRole.length, 1)
    for (const role of [...ROLES, null, undefined]) {
        assert.equal(isStaffRole(role), catalogIsStaffRole(ROLE_DEFINITIONS, role))
        for (const permission of PERMISSIONS) {
            assert.equal(
                roleHasPermission(role, permission),
                catalogRoleHasPermission(ROLE_DEFINITIONS, role, permission),
            )
        }
    }
})

test('the catalog logic is not reachable through the package exports', async () => {
    await assert.rejects(import('shared/access/catalog-policy'), {
        code: 'ERR_PACKAGE_PATH_NOT_EXPORTED',
    })
    for (const entry of ['shared', 'shared/access']) {
        const exported = await import(entry)
        assert.equal('catalogRoleHasPermission' in exported, false, entry)
        assert.equal('catalogIsStaffRole' in exported, false, entry)
    }
})
