import type { RouteRecordRaw } from 'vue-router'
import { isStaffRole, roleHasPermission, type Permission, type Role } from 'shared/access'

import { SIGNED_IN_HOME } from '@/utils/navigation-target'
import { staffMfaTarget, type StaffMfaReason } from '@/utils/staff-mfa'
// @module-imports
import { supportModuleAdminPages } from '@/modules/support'

// The pages of the admin area and the permission each one needs; the router (`ADMIN_ROUTES`),
// the menu and the dashboard read this one list. A module adds its pages at the `admin-pages` slot. Hiding is a convenience: the backend checks every request.

export interface AdminPage {
    path: string
    /** The route name (a page keeps it across releases: links and tests name it). */
    name: string
    /** The locale key of the name of the page (`admin.pages.*`): the menu and the dashboard show it. */
    labelKey: string
    icon: string
    permission: Permission
    /** The page, a lazy chunk. */
    component: () => Promise<unknown>
}

export const ADMIN_PAGES: readonly AdminPage[] = [
    // @module-slot admin-pages
    ...supportModuleAdminPages,
    {
        path: '/admin/users',
        name: 'AdminUsers',
        labelKey: 'admin.pages.users',
        icon: 'users',
        permission: 'users.read',
        component: () => import('@/views/admin/AdminUsersView.vue'),
    },
    {
        path: '/admin/user-online',
        name: 'AdminUserOnline',
        labelKey: 'admin.pages.userOnline',
        icon: 'online-users',
        permission: 'users.read',
        component: () => import('@/views/admin/AdminUserOnlineView.vue'),
    },
    {
        path: '/admin/history-online',
        name: 'AdminHistoryOnline',
        labelKey: 'admin.pages.historyOnline',
        icon: 'history-online',
        permission: 'users.sensitive.read',
        component: () => import('@/views/admin/AdminHistoryOnlineView.vue'),
    },
    {
        path: '/admin/audit-log',
        name: 'AdminAuditLog',
        labelKey: 'admin.pages.auditLog',
        icon: 'audit-log',
        permission: 'audit.read.account',
        component: () => import('@/views/admin/AdminAuditLogView.vue'),
    },
]

/** The children of the `/admin` route: one per page, with the permission it needs in `meta`. */
export const ADMIN_ROUTES: RouteRecordRaw[] = ADMIN_PAGES.map((page) => ({
    path: page.path.replace(/^\/admin\//, ''),
    name: page.name,
    component: page.component,
    meta: { permission: page.permission },
}))

export const adminPagesFor = (role: Role | null | undefined): AdminPage[] =>
    ADMIN_PAGES.filter((page) => roleHasPermission(role, page.permission))

/**
 * Where a navigation into the admin area must go instead, or null when it may stay:
 * a role with no admin permission goes to the dashboard; a session the admin area refused for
 * the staff MFA rule goes to the account's security section, which explains it;
 * `/admin` itself and a page the role may not see go to the first page it may see.
 */
export function adminRedirect(
    path: string,
    permission: Permission | undefined,
    role: Role | null | undefined,
    mfaRefusal: StaffMfaReason | null = null,
): string | null {
    if (!isStaffRole(role)) return SIGNED_IN_HOME
    if (mfaRefusal !== null) return staffMfaTarget(mfaRefusal)
    const first = adminPagesFor(role)[0]?.path ?? SIGNED_IN_HOME
    const normalized = path.replace(/\/+$/, '')
    if (normalized === '/admin') return first
    if (permission !== undefined && !roleHasPermission(role, permission)) return first
    return null
}
