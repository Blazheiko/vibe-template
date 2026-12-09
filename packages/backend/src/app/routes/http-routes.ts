import { accountRoutes } from '#app/features/account/routes.js'
import { adminRoutes } from '#app/features/admin/routes.js'
import {
    authMethodsRoutes,
    credentialRoutes,
    logoutRoutes,
    sessionEndRoutes,
    signInRoutes,
} from '#app/features/auth/routes.js'
import { avatarRoutes } from '#app/features/avatar/routes.js'
import { healthRoutes } from '#app/features/health/routes.js'
import { mainRoutes } from '#app/features/main/routes.js'
import {
    mfaRoutes,
    mfaSignInRoutes,
    passkeyRoutes,
    passkeySignInRoutes,
    stepUpRoutes,
} from '#app/features/mfa/routes.js'
import { notificationRoutes } from '#app/features/notifications/routes.js'
import { oauthRoutes } from '#app/features/oauth/routes.js'
import { pushSubscriptionRoutes } from '#app/features/push-subscriptions/routes.js'
import type { HttpRouteList } from '#app/routing/contract-types.js'
// @module-imports
import { supportModuleRoutes } from '#app/modules/support/routes.js'
import { aiModuleRoutes } from '#app/modules/ai/routes.js'

// The route table: the routes of every feature, each declared with its schemas in the feature's
// routes.ts (docs/adr/0005-route-contracts.md). The order is the order of the table. A module
// (app/modules/<name>) adds its routes at the `routes` slot, through its routes.ts, and its import
// under `@module-imports` (documentation/backend/architecture.md, "Модулі").
export default [
    ...healthRoutes,
    authMethodsRoutes,
    {
        // The `auth` group: session and CSRF on every route, 10/min per route. Its routes come
        // from the auth and mfa features, in this order: registration and sign-in, the second
        // sign-in step, logout, the step-up, the end of a session, then the password,
        // verification, link and sign-in method routes. The group is declared here, the one
        // module that may import the routes.ts of both features (layering.spec.ts).
        group: [
            ...signInRoutes,
            ...mfaSignInRoutes,
            ...logoutRoutes,
            ...stepUpRoutes,
            ...sessionEndRoutes,
            ...credentialRoutes,
        ],
        description: 'Auth routes',
        middlewares: ['session_web', 'csrf_guard'],
        prefix: 'auth',
        rateLimit: { windowMs: 60_000, maxRequests: 10 },
    },
    passkeySignInRoutes,
    ...oauthRoutes,
    mainRoutes,
    ...pushSubscriptionRoutes,
    avatarRoutes,
    accountRoutes,
    mfaRoutes,
    passkeyRoutes,
    notificationRoutes,
    // @module-slot routes
    ...supportModuleRoutes,
    ...aiModuleRoutes,
    ...adminRoutes,
] satisfies HttpRouteList
