import { defineAsyncComponent, type Component } from 'vue'
import type { RouteRecordRaw } from 'vue-router'
import type { ModuleAccountSection } from '@/components/account/account-sections'
import SocialAuthButtons from '@/components/SocialAuthButtons.vue'

// The public entry of the `oauth` module in the frontend (modules/oauth/module.json): what the
// assembly points take from it, each at its named slot (`// @module-slot <name>`): the router, the
// other ways to sign in under the sign-in and registration forms, and the account page. The base
// code imports the module only here (module-boundary.spec.ts). The link confirmation page is a
// lazy chunk and the account section loads with the account page; the provider buttons are part
// of the sign-in page, as they were.

/** The `router` slot of router/index.ts: the mailed link that confirms an OAuth sign-in into an existing account. */
export const oauthModuleRoutes: RouteRecordRaw[] = [
    {
        path: '/oauth/link/confirm',
        name: 'OAuthLinkConfirm',
        component: () => import('@/views/OAuthLinkConfirmView.vue'),
        meta: { public: true },
    },
]

/** The `sign-in-options` slot of components/auth/sign-in-options.ts: the provider buttons. */
export const oauthModuleSignInOptions: readonly Component[] = [SocialAuthButtons]

/** The `account-sign-in` slot of components/account/account-sections.ts. */
export const oauthModuleAccountSections: readonly ModuleAccountSection[] = [
    {
        id: 'sign-in-methods',
        title: 'account.signInMethods.title',
        component: defineAsyncComponent(
            () => import('@/components/account/AccountSignInMethods.vue'),
        ),
    },
]
