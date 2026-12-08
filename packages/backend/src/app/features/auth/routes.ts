import {
    ChangePasswordInputSchema,
    EmptyFormInputSchema,
    ForgotPasswordInputSchema,
    LinkEmailStartInputSchema,
    LinkPhoneConfirmInputSchema,
    LinkPhoneStartInputSchema,
    LoginInputSchema,
    LogoutInputSchema,
    RegisterEmailInputSchema,
    RegisterPhoneCompleteInputSchema,
    RegisterPhoneConfirmInputSchema,
    RegisterPhoneStartInputSchema,
    ResetPasswordInputSchema,
    ResetPhoneCompleteInputSchema,
    ResetPhoneStartInputSchema,
    UnlinkSignInMethodInputSchema,
    VerifyEmailInputSchema,
} from 'shared/schemas'
import {
    AuthMethodsResponseSchema,
    ChangePasswordResponseSchema,
    ForgotPasswordResponseSchema,
    GetSignInMethodsResponseSchema,
    LinkEmailStartResponseSchema,
    LinkPhoneConfirmResponseSchema,
    LinkPhoneStartResponseSchema,
    LoginResponseSchema,
    LogoutAllResponseSchema,
    LogoutResponseSchema,
    RegisterEmailResponseSchema,
    RegisterPhoneCompleteResponseSchema,
    RegisterPhoneConfirmResponseSchema,
    RegisterPhoneStartResponseSchema,
    ResendVerificationEmailResponseSchema,
    ResetPasswordResponseSchema,
    ResetPhoneCompleteResponseSchema,
    ResetPhoneStartResponseSchema,
    UnlinkSignInMethodResponseSchema,
    VerifyEmailResponseSchema,
} from 'shared/responses'
import { authContracts } from 'shared/contracts'

import type { RouteItem, groupRouteItem } from '#vendor/types/types.js'
import type { HttpMiddlewareName } from '#app/middlewares/kernel.js'
import {
    defineAuthenticatedRoute,
    defineRoute,
    signedInRoute,
} from '#app/routing/contract-route.js'
import CredentialsController from './credentials-controller.js'
import SignInController from './sign-in-controller.js'
import SignInMethodsController from './sign-in-methods-controller.js'

// The routes of the auth feature: each names its contract and its schemas here
// (docs/adr/0005-route-contracts.md, "Схеми біля маршруту").

// Read by the sign-in page before any session exists. Without session_web and csrf_guard no
// cookie is created; the answer does not depend on the caller.
export const authMethodsRoutes: groupRouteItem<HttpMiddlewareName> = {
    group: [
        defineRoute({
            contract: authContracts.methods,
            schemas: { response: AuthMethodsResponseSchema },
            handler: SignInController.methods,
            description: 'Phone capabilities of this backend',
        }),
    ],
    description: 'Public auth capabilities',
    prefix: 'auth',
    rateLimit: { windowMs: 60_000, maxRequests: 60 },
}

// The routes below sit in the `auth` group of http-routes.ts, whose session, CSRF and per-route
// limit they take. The group also holds the second sign-in step and the step-up of the mfa
// feature at their places between them, so it is assembled there.

// Registration and the password sign-in, the first routes of the `auth` group; the second
// sign-in step follows them.
export const signInRoutes: readonly RouteItem[] = [
    defineRoute({
        contract: authContracts.registerEmail,
        schemas: { body: RegisterEmailInputSchema, response: RegisterEmailResponseSchema },
        handler: SignInController.registerByEmail,
        description: 'Register a new user by email',
    }),
    defineRoute({
        contract: authContracts.registerPhoneStart,
        schemas: {
            body: RegisterPhoneStartInputSchema,
            response: RegisterPhoneStartResponseSchema,
        },
        handler: SignInController.startPhoneRegistration,
        description: 'Start phone-based registration',
    }),
    defineRoute({
        contract: authContracts.registerPhoneConfirm,
        schemas: {
            body: RegisterPhoneConfirmInputSchema,
            response: RegisterPhoneConfirmResponseSchema,
        },
        handler: SignInController.confirmPhoneRegistration,
        description: 'Confirm phone registration challenge',
    }),
    defineRoute({
        contract: authContracts.registerPhoneComplete,
        schemas: {
            body: RegisterPhoneCompleteInputSchema,
            response: RegisterPhoneCompleteResponseSchema,
        },
        handler: SignInController.completePhoneRegistration,
        description: 'Complete phone registration profile and password',
    }),
    defineRoute({
        contract: authContracts.login,
        schemas: { body: LoginInputSchema, response: LoginResponseSchema },
        handler: SignInController.login,
        description: 'Login a user by email or phone identifier',
    }),
]

// The logout, after the second sign-in step and before the step-up. A recovery session may
// leave by it.
export const logoutRoutes: readonly RouteItem[] = [
    signedInRoute(
        defineAuthenticatedRoute({
            contract: authContracts.logout,
            schemas: { body: LogoutInputSchema, response: LogoutResponseSchema },
            handler: SignInController.logout,
            description: 'Logout a user',
            allowInRecovery: true,
        }),
    ),
]

// The end of a recovery session and the logout on every device, right after the step-up.
export const sessionEndRoutes: readonly RouteItem[] = [
    signedInRoute(
        defineAuthenticatedRoute({
            contract: authContracts.recoveryFinish,
            schemas: { body: EmptyFormInputSchema, response: LogoutResponseSchema },
            handler: SignInController.recoveryFinish,
            description: 'End a recovery session; sign in again afterwards',
            allowInRecovery: true,
        }),
    ),
    signedInRoute(
        defineAuthenticatedRoute({
            contract: authContracts.logoutAll,
            schemas: { body: EmptyFormInputSchema, response: LogoutAllResponseSchema },
            handler: SignInController.logoutAll,
            description: 'Logout all devices',
        }),
    ),
]

// The password change and reset, the email verification, the phone and email links and the
// sign-in methods, the last routes of the `auth` group. The reset and verification routes are open
// to a caller without a session; the others are for the signed-in user.
export const credentialRoutes: readonly RouteItem[] = [
    signedInRoute(
        defineAuthenticatedRoute({
            contract: authContracts.changePassword,
            schemas: { body: ChangePasswordInputSchema, response: ChangePasswordResponseSchema },
            handler: CredentialsController.changePassword,
            description: 'Change or set user password',
        }),
    ),
    defineRoute({
        contract: authContracts.forgotPassword,
        schemas: { body: ForgotPasswordInputSchema, response: ForgotPasswordResponseSchema },
        handler: CredentialsController.forgotPassword,
        description: 'Request password reset email',
        rateLimit: { windowMs: 60_000, maxRequests: 3 },
    }),
    defineRoute({
        contract: authContracts.resetPhoneStart,
        schemas: { body: ResetPhoneStartInputSchema, response: ResetPhoneStartResponseSchema },
        handler: CredentialsController.startPhonePasswordReset,
        description: 'Start phone-based password reset flow',
    }),
    defineRoute({
        contract: authContracts.resetPhoneComplete,
        schemas: {
            body: ResetPhoneCompleteInputSchema,
            response: ResetPhoneCompleteResponseSchema,
        },
        handler: CredentialsController.completePhonePasswordReset,
        description: 'Complete phone-based password reset flow',
    }),
    defineRoute({
        contract: authContracts.resetPassword,
        schemas: { body: ResetPasswordInputSchema, response: ResetPasswordResponseSchema },
        handler: CredentialsController.resetPassword,
        description: 'Reset password using a one-time token',
        rateLimit: { windowMs: 60_000, maxRequests: 10 },
    }),
    defineRoute({
        contract: authContracts.verifyEmail,
        schemas: { body: VerifyEmailInputSchema, response: VerifyEmailResponseSchema },
        handler: CredentialsController.verifyEmail,
        description: 'Confirm user email by verification token',
        rateLimit: { windowMs: 60_000, maxRequests: 10 },
    }),
    signedInRoute(
        defineAuthenticatedRoute({
            contract: authContracts.resendVerificationEmail,
            schemas: {
                body: EmptyFormInputSchema,
                response: ResendVerificationEmailResponseSchema,
            },
            handler: CredentialsController.resendVerificationEmail,
            description: 'Resend verification email to authenticated user',
            rateLimit: { windowMs: 60_000, maxRequests: 3 },
        }),
    ),
    signedInRoute(
        defineAuthenticatedRoute({
            contract: authContracts.linkPhoneStart,
            schemas: { body: LinkPhoneStartInputSchema, response: LinkPhoneStartResponseSchema },
            handler: CredentialsController.startPhoneLink,
            description: 'Start linking a phone to the current account',
        }),
    ),
    signedInRoute(
        defineAuthenticatedRoute({
            contract: authContracts.linkPhoneConfirm,
            schemas: {
                body: LinkPhoneConfirmInputSchema,
                response: LinkPhoneConfirmResponseSchema,
            },
            handler: CredentialsController.confirmPhoneLink,
            description: 'Confirm and link a phone to the current account',
        }),
    ),
    signedInRoute(
        defineAuthenticatedRoute({
            contract: authContracts.linkEmailStart,
            schemas: { body: LinkEmailStartInputSchema, response: LinkEmailStartResponseSchema },
            handler: CredentialsController.startEmailLink,
            description:
                'Send an email verification link for adding an email to the current account',
        }),
    ),
    signedInRoute(
        defineAuthenticatedRoute({
            contract: authContracts.signInMethods,
            schemas: { response: GetSignInMethodsResponseSchema },
            handler: SignInMethodsController.list,
            description: 'List the sign-in methods linked to the current account',
        }),
    ),
    signedInRoute(
        defineAuthenticatedRoute({
            contract: authContracts.unlinkSignInMethod,
            schemas: {
                body: UnlinkSignInMethodInputSchema,
                response: UnlinkSignInMethodResponseSchema,
            },
            handler: SignInMethodsController.unlink,
            description: 'Remove a linked sign-in method from the current account',
        }),
    ),
]
