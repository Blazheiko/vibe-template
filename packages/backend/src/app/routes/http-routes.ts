import HealthController from '#app/controllers/http/core/health-controller.js'
import { defineRoute } from '#app/routes/contract-schemas/index.js'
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
import { llmUsageRoutes } from '#app/features/llm-usage/routes.js'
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
import { promptRoutes } from '#app/features/prompts/routes.js'
import { pushSubscriptionRoutes } from '#app/features/push-subscriptions/routes.js'
import { supportRoutes } from '#app/features/support/routes.js'
import type { HttpRouteList } from '#app/routing/contract-registry.js'
import { mainContracts } from 'shared/contracts'

export default [
    defineRoute({
        contract: mainContracts.ping,
        handler: HealthController.ping.bind(HealthController),
        description: 'Ping',
    }),
    defineRoute({
        contract: mainContracts.ready,
        handler: HealthController.ready.bind(HealthController),
        description: 'Readiness: 200 when PostgreSQL and Redis answer, 503 otherwise',
    }),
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
    ...supportRoutes,
    promptRoutes,
    llmUsageRoutes,
    ...adminRoutes,
] satisfies HttpRouteList
