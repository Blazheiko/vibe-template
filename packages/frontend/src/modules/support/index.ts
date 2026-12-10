import type { RouteRecordRaw } from 'vue-router'
import type { ModuleDashboardCard } from '@/components/dashboard/dashboard-cards'
import type { MenuLink } from '@/components/menu/menu-items'
import type { AdminPage } from '@/views/admin/admin-pages'
import { useSupportStore } from '@/stores/support'

// The public entry of the `support` module in the frontend
// (docs/plan/template-simplification-f4-tasks.md, feat-398): what the assembly points take from
// it, each at its named slot (`// @module-slot <name>`): the router, the menu, the admin pages,
// the dashboard card and the sign-out. The base code imports the module only here (module-boundary.spec.ts). The pages
// are lazy chunks, so the cold /login loads none of them.

/** The `router` slot of router/index.ts: the support chat. */
export const supportModuleRoutes: RouteRecordRaw[] = [
    {
        path: '/support',
        name: 'Support',
        component: () => import('@/views/SupportView.vue'),
        meta: {
            requiresAuth: true,
            ownScroll: true,
        },
    },
]

/** The `admin-routes` slot of router/index.ts: the children of `/admin`. */
export const supportModuleAdminRoutes: RouteRecordRaw[] = [
    {
        path: 'knowledge-base',
        name: 'AdminKnowledgeBase',
        component: () => import('@/views/admin/AdminKnowledgeBaseView.vue'),
        meta: { permission: 'kb.read' },
    },
]

/** The `admin-pages` slot of views/admin/admin-pages.ts. */
export const supportModuleAdminPages: readonly AdminPage[] = [
    { path: '/admin/knowledge-base', label: 'Knowledge Base', icon: 'kb', permission: 'kb.read' },
]

/** The `menu-navigation` slot of components/menu/menu-items.ts. */
export const supportModuleNavigationItems: readonly MenuLink[] = [
    {
        labelKey: 'menu.support',
        path: '/support',
        icon: 'M12 2a10 10 0 1 0 10 10A10.01 10.01 0 0 0 12 2Zm1 17h-2v-2h2Zm2.07-7.75-.9.92A3.49 3.49 0 0 0 13 15h-2v-.5a4 4 0 0 1 1.17-2.83l1.24-1.26A1.96 1.96 0 0 0 14 9a2 2 0 0 0-4 0H8a4 4 0 0 1 8 0 3.2 3.2 0 0 1-.93 2.25Z',
    },
]

/** The `menu-legal` slot of components/menu/menu-items.ts: support, with its own icon. */
export const supportModuleLegalItems: readonly MenuLink[] = [
    {
        labelKey: 'menu.support',
        path: '/support',
        icon: 'M12 1c-4.97 0-9 4.03-9 9v7c0 1.66 1.34 3 3 3h3v-8H5v-2c0-3.87 3.13-7 7-7s7 3.13 7 7v2h-4v8h3c1.66 0 3-1.34 3-3v-7c0-4.97-4.03-9-9-9z',
    },
]

/** The `dashboard-cards` slot of components/dashboard/dashboard-cards.ts: the support chat. */
export const supportModuleDashboardCards: readonly ModuleDashboardCard[] = [
    {
        id: 'support',
        to: '/support',
        icon: 'help-circle',
        title: 'dashboard.support.title',
        text: 'dashboard.support.text',
    },
]

/**
 * The `session-reset` slot of composables/useSessionLifecycle.ts: what a sign-out clears of the
 * module. Called in a component's setup, as the store is.
 */
export function useSupportModuleSessionReset(): () => void {
    const supportStore = useSupportStore()
    return () => {
        supportStore.reset()
    }
}
