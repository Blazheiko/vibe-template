// The permission checks over a catalog given as an argument. Internal to `shared`: no entry of
// package.json `exports` reaches this module, so the backend and the frontend cannot apply
// another catalog by accident. The public roleHasPermission and isStaffRole of ./index.ts call
// these with ROLE_DEFINITIONS; the property tests (test/access-properties.test.js) import the
// built module by its path to run the same logic over generated catalogs.
import type { Permission, Role, RoleCatalog } from './index.js'

/** Whether `role` has `permission` in `catalog`; a missing role has none. */
export function catalogRoleHasPermission(
    catalog: RoleCatalog,
    role: Role | null | undefined,
    permission: Permission,
): boolean {
    if (role === null || role === undefined) return false
    return catalog[role].permissions.includes(permission)
}

/** Whether `role` has at least one permission in `catalog`; a missing role has none. */
export function catalogIsStaffRole(catalog: RoleCatalog, role: Role | null | undefined): boolean {
    if (role === null || role === undefined) return false
    return catalog[role].permissions.length > 0
}
