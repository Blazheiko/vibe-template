import { createRouter, createWebHistory } from 'vue-router'
import { redirectWithoutUrlToken } from '@/utils/one-time-url-token'
import { createScrollRestore, watchContentOf } from '@/router/scroll-restore'
import type { RouteRecordRaw } from 'vue-router'
import Login from '@/views/Login.vue'
import { adminRedirect } from '@/views/admin/admin-pages'
import { recoveryGuardTarget } from '@/utils/navigation-target'
import { useUserStore, waitForApp } from '@/stores/user'

// feat-278: every page except Login is a lazy chunk, so a cold /login loads only the sign-in
// page. A chunk that fails to load is recovered by utils/preload-recovery.ts.
// Не вызывайте store вне функции навигационной защиты
// const userStore = useUserStore()
const routes: RouteRecordRaw[] = [
    {
        path: '/',
        name: 'Home',
        component: Login,
        meta: { public: true, hideHeader: true },
    },
    {
        path: '/login',
        name: 'Login',
        component: Login,
        meta: { public: true, hideHeader: true, authModal: 'login' },
    },
    {
        path: '/register',
        name: 'Register',
        component: Login,
        meta: { public: true, hideHeader: true, authModal: 'register' },
    },
    {
        path: '/verify-email',
        name: 'VerifyEmail',
        component: () => import('@/views/VerifyEmailView.vue'),
        meta: { public: true },
    },
    {
        // feat-097: the mailed link that confirms an OAuth sign-in into an existing account.
        path: '/oauth/link/confirm',
        name: 'OAuthLinkConfirm',
        component: () => import('@/views/OAuthLinkConfirmView.vue'),
        meta: { public: true },
    },
    {
        path: '/reset-password',
        name: 'ResetPassword',
        component: () => import('@/views/ResetPasswordView.vue'),
        meta: { public: true },
    },
    {
        path: '/support',
        name: 'Support',
        component: () => import('@/views/SupportView.vue'),
        meta: {
            requiresAuth: true,
            ownScroll: true,
        },
    },
    // feat-296 (Р13): where a sign-in ends, the logo and the menu lead.
    {
        path: '/dashboard',
        name: 'Dashboard',
        component: () => import('@/views/DashboardView.vue'),
        meta: { requiresAuth: true },
    },
    {
        path: '/account',
        name: 'UserAccount',
        component: () => import('@/views/UserAccount.vue'),
        meta: {
            requiresAuth: true,
        },
    },
    // feat-236 (Р7, Р11): the notification center.
    {
        path: '/notifications',
        name: 'Notifications',
        component: () => import('@/views/NotificationsView.vue'),
        meta: { requiresAuth: true },
    },
    {
        path: '/notifications/:id/open',
        name: 'NotificationOpen',
        component: () => import('@/views/NotificationOpenView.vue'),
        meta: { requiresAuth: true },
    },
    {
        path: '/about',
        name: 'About',
        component: () => import('@/views/ManifestoSocial.vue'),
        meta: { public: true },
    },
    {
        path: '/privacy-policy',
        name: 'PrivacyPolicy',
        component: () => import('@/views/PrivacyPolicy.vue'),
        meta: { public: true },
    },
    {
        path: '/terms',
        name: 'TermsAndConditions',
        component: () => import('@/views/TermsAndConditions.vue'),
        meta: { public: true },
    },
    {
        path: '/cookies',
        name: 'CookiesPolicy',
        component: () => import('@/views/CookiesPolicy.vue'),
        meta: { public: true },
    },
    {
        path: '/ai-policy',
        name: 'AiPolicy',
        component: () => import('@/views/AiPolicy.vue'),
        meta: { public: true },
    },
    {
        path: '/admin',
        component: () => import('@/views/admin/AdminLayout.vue'),
        // feat-240: `/admin` itself goes to the first page the role may see (the guard below).
        meta: { requiresAuth: true, requiresStaff: true, ownScroll: true },
        children: [
            {
                path: 'knowledge-base',
                name: 'AdminKnowledgeBase',
                component: () => import('@/views/admin/AdminKnowledgeBaseView.vue'),
                meta: { permission: 'kb.read' },
            },
            {
                path: 'users',
                name: 'AdminUsers',
                component: () => import('@/views/admin/AdminUsersView.vue'),
                meta: { permission: 'users.read' },
            },
            {
                path: 'user-online',
                name: 'AdminUserOnline',
                component: () => import('@/views/admin/AdminUserOnlineView.vue'),
                meta: { permission: 'users.read' },
            },
            {
                path: 'history-online',
                name: 'AdminHistoryOnline',
                component: () => import('@/views/admin/AdminHistoryOnlineView.vue'),
                meta: { permission: 'users.sensitive.read' },
            },
            {
                path: 'audit-log',
                name: 'AdminAuditLog',
                component: () => import('@/views/admin/AdminAuditLogView.vue'),
                meta: { permission: 'audit.read.account' },
            },
        ],
    },
    // feat-350 (T9): the e2e scroll fixture, only in the mock e2e build (playwright.config.ts).
    // The condition is a build-time constant, so the normal build drops the route and its chunk.
    ...(import.meta.env.VITE_E2E_SCROLL_FIXTURE === 'true'
        ? [
              {
                  path: '/__e2e/scroll',
                  name: 'E2eScrollFixture',
                  component: () => import('@/views/e2e/ScrollFixtureView.vue'),
                  meta: { public: true },
              },
          ]
        : []),
    {
        // feat-284: an address no route has. Public, so App.vue does not send an anonymous
        // visitor from it to /login; the server still answers the SPA shell with 200.
        path: '/:pathMatch(.*)*',
        name: 'NotFound',
        component: () => import('@/views/NotFoundView.vue'),
        meta: { public: true },
    },
]

// feat-350 (Р4): the page scrolls in the window. A new page starts at the top, or at its fragment
// (feat-236 Р7: `/account#sessions` from a notification opens the page at that section, below the
// sticky header: the document's scroll-padding-top plus the anchor's scroll-margin-top, Р5);
// Back and Forward bring the position of that history entry back, waiting for a page that loads
// its data (feat-306). scroll-restore.ts decides and waits; `scrollBehavior` is only the adapter to
// it (deprecated in vue-router 5.4).
const restore = createScrollRestore({
    win: window,
    doc: document,
    // The page in `#app` growing (its data has loaded) is what a wait for a position waits for.
    watchContent: (callback) => {
        const app = document.getElementById('app')
        return app === null ? () => undefined : watchContentOf(app, callback)
    },
})

const history = createWebHistory(import.meta.env.BASE_URL)
const router = createRouter({
    history,
    routes,
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- feat-350 Р4: a temporary adapter; the guarantees are tested in scroll-integration.spec.ts, not the API
    scrollBehavior: restore.behavior,
})
// The user scrolling while a position or a fragment is still waited for takes over.
restore.listenUserIntent()

// The first global guard: a newer navigation ends the old wait before it waits for anything
// (waitForApp below). A navigation blocked in a component's beforeRouteLeave, which runs earlier,
// does not (the documented bound of Р4).
router.beforeEach(() => {
    restore.cancel()
})

// feat-205: the one-time token of a mailed link does not stay in the address. main.ts takes it
// out before the first navigation (strip-url-token.ts); this guard does the same for a
// navigation that carries one inside the application. The page reads it with readUrlToken.
router.beforeEach((to) => redirectWithoutUrlToken(to))

// Ждём initializeApp только для защищённых маршрутов, чтобы публичные token-flow
// страницы не зависали до инициализации auth.
router.beforeEach(async (to) => {
    const requiresAuth = to.matched.some((record) => record.meta.requiresAuth)
    const requiresStaff = to.matched.some((record) => record.meta.requiresStaff)
    const requiresAppReady = requiresAuth || requiresStaff

    if (requiresAppReady) {
        await waitForApp()
    }

    const userStore = useUserStore()
    const isAuthenticated = userStore.hasUser()

    if (requiresAuth && !isAuthenticated) {
        const redirect = to.fullPath !== '/' ? to.fullPath : undefined
        return redirect !== undefined ? `/login?redirect=${encodeURIComponent(redirect)}` : '/login'
    }
    // feat-296 (Р13): a recovery session opens only the recovery wizard of the account page.
    const recovery = recoveryGuardTarget({
        path: to.path,
        requiresAuth,
        // Not only null: a partial answer (a test double) can leave it undefined.
        recovery: Boolean(userStore.recovery),
    })
    if (recovery !== null) return recovery
    if (requiresStaff) {
        // feat-240 (Р10): a page the role may not see goes to the first one it may; feat-247: a
        // session refused for the staff MFA rule goes to the account's security section.
        const redirect = adminRedirect(
            to.path,
            to.meta.permission,
            userStore.user?.role,
            userStore.staffMfaRefusal,
        )
        if (redirect !== null) return redirect
    }
    return true
})

export default router
