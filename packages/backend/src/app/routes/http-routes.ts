import HealthController from '#app/controllers/http/core/health-controller.js'
import AuthController from '#app/controllers/http/auth/auth-controller.js'
import SignInMethodsController from '#app/controllers/http/auth/sign-in-methods-controller.js'
import { defineRoute } from '#app/routes/contract-schemas/index.js'
import { accountRoutes } from '#app/features/account/routes.js'
import { adminRoutes } from '#app/features/admin/routes.js'
import {
    authMethodsRoutes,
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
import { authContracts, mainContracts } from 'shared/contracts'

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
        // The `auth` group: session and CSRF on every route, 10/min per route. Its first routes
        // come from the auth and mfa features, in this order: registration and sign-in, the
        // second sign-in step, logout, the step-up, the end of a session. The password,
        // verification and link routes below take their schemas from the registry.
        group: [
            ...signInRoutes,
            ...mfaSignInRoutes,
            ...logoutRoutes,
            ...stepUpRoutes,
            ...sessionEndRoutes,
            defineRoute({
                contract: authContracts.changePassword,
                handler: AuthController.changePassword.bind(AuthController),
                description: 'Change or set user password',
                middlewares: ['auth_guard'],
            }),
            defineRoute({
                contract: authContracts.forgotPassword,
                handler: AuthController.forgotPassword.bind(AuthController),
                description: 'Request password reset email',
                rateLimit: { windowMs: 60_000, maxRequests: 3 },
            }),
            defineRoute({
                contract: authContracts.resetPhoneStart,
                handler: AuthController.startPhonePasswordReset.bind(AuthController),
                description: 'Start phone-based password reset flow',
            }),
            defineRoute({
                contract: authContracts.resetPhoneComplete,
                handler: AuthController.completePhonePasswordReset.bind(AuthController),
                description: 'Complete phone-based password reset flow',
            }),
            defineRoute({
                contract: authContracts.resetPassword,
                handler: AuthController.resetPassword.bind(AuthController),
                description: 'Reset password using a one-time token',
                rateLimit: { windowMs: 60_000, maxRequests: 10 },
            }),
            defineRoute({
                contract: authContracts.verifyEmail,
                handler: AuthController.verifyEmail.bind(AuthController),
                description: 'Confirm user email by verification token',
                rateLimit: { windowMs: 60_000, maxRequests: 10 },
            }),
            defineRoute({
                contract: authContracts.resendVerificationEmail,
                handler: AuthController.resendVerificationEmail.bind(AuthController),
                description: 'Resend verification email to authenticated user',
                middlewares: ['auth_guard'],
                rateLimit: { windowMs: 60_000, maxRequests: 3 },
            }),
            defineRoute({
                contract: authContracts.linkPhoneStart,
                handler: AuthController.startPhoneLink.bind(AuthController),
                description: 'Start linking a phone to the current account',
                middlewares: ['auth_guard'],
            }),
            defineRoute({
                contract: authContracts.linkPhoneConfirm,
                handler: AuthController.confirmPhoneLink.bind(AuthController),
                description: 'Confirm and link a phone to the current account',
                middlewares: ['auth_guard'],
            }),
            defineRoute({
                contract: authContracts.linkEmailStart,
                handler: AuthController.startEmailLink.bind(AuthController),
                description:
                    'Send an email verification link for adding an email to the current account',
                middlewares: ['auth_guard'],
            }),
            defineRoute({
                contract: authContracts.signInMethods,
                handler: SignInMethodsController.list.bind(SignInMethodsController),
                description: 'List the sign-in methods linked to the current account',
                middlewares: ['auth_guard'],
            }),
            defineRoute({
                contract: authContracts.unlinkSignInMethod,
                handler: SignInMethodsController.unlink.bind(SignInMethodsController),
                description: 'Remove a linked sign-in method from the current account',
                middlewares: ['auth_guard'],
            }),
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
