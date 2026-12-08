import HealthController from '#app/controllers/http/core/health-controller.js'
import AuthController from '#app/controllers/http/auth/auth-controller.js'
import SignInMethodsController from '#app/controllers/http/auth/sign-in-methods-controller.js'
import LlmUsageController from '#app/controllers/http/ai/usage/llm-usage-controller.js'
import { defineRoute } from '#app/routes/contract-schemas/index.js'
import { accountRoutes } from '#app/features/account/routes.js'
import { adminRoutes } from '#app/features/admin/routes.js'
import { avatarRoutes } from '#app/features/avatar/routes.js'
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
import { adminContracts, authContracts, mainContracts } from 'shared/contracts'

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
    {
        // Read by the sign-in page before any session exists. Without session_web
        // and csrf_guard no cookie is created; the answer does not depend on the caller.
        group: [
            defineRoute({
                contract: authContracts.methods,
                handler: AuthController.methods.bind(AuthController),
                description: 'Phone capabilities of this backend',
            }),
        ],
        description: 'Public auth capabilities',
        prefix: 'auth',
        rateLimit: { windowMs: 60_000, maxRequests: 60 },
    },
    {
        group: [
            defineRoute({
                contract: authContracts.registerEmail,
                handler: AuthController.registerByEmail.bind(AuthController),
                description: 'Register a new user by email',
            }),
            defineRoute({
                contract: authContracts.registerPhoneStart,
                handler: AuthController.startPhoneRegistration.bind(AuthController),
                description: 'Start phone-based registration',
            }),
            defineRoute({
                contract: authContracts.registerPhoneConfirm,
                handler: AuthController.confirmPhoneRegistration.bind(AuthController),
                description: 'Confirm phone registration challenge',
            }),
            defineRoute({
                contract: authContracts.registerPhoneComplete,
                handler: AuthController.completePhoneRegistration.bind(AuthController),
                description: 'Complete phone registration profile and password',
            }),
            defineRoute({
                contract: authContracts.login,
                handler: AuthController.login.bind(AuthController),
                description: 'Login a user by email or phone identifier',
            }),
            ...mfaSignInRoutes,
            defineRoute({
                contract: authContracts.logout,
                handler: AuthController.logout.bind(AuthController),
                description: 'Logout a user',
                middlewares: ['auth_guard'],
                allowInRecovery: true,
            }),
            ...stepUpRoutes,
            defineRoute({
                contract: authContracts.recoveryFinish,
                handler: AuthController.recoveryFinish.bind(AuthController),
                description: 'End a recovery session; sign in again afterwards',
                middlewares: ['auth_guard'],
                allowInRecovery: true,
            }),
            defineRoute({
                contract: authContracts.logoutAll,
                handler: AuthController.logoutAll.bind(AuthController),
                description: 'Logout all devices',
                middlewares: ['auth_guard'],
            }),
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
    {
        group: [
            defineRoute({
                contract: adminContracts.textUsage,
                handler: LlmUsageController.getTextUsage.bind(LlmUsageController),
                description: 'Get retained Support AI text token usage (admin)',
            }),
            defineRoute({
                contract: adminContracts.usageStats,
                handler: LlmUsageController.getStats.bind(LlmUsageController),
                description: 'Get retained Support AI usage aggregate stats (admin)',
            }),
        ],
        description: 'Admin retained LLM usage',
        middlewares: ['session_web', 'csrf_guard', 'auth_guard', 'can:ai_usage.read'],
        prefix: 'admin',
    },
    ...adminRoutes,
] satisfies HttpRouteList
