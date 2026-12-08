import {
    EmptyFormInputSchema,
    LoginInputSchema,
    LogoutInputSchema,
    RegisterEmailInputSchema,
    RegisterPhoneCompleteInputSchema,
    RegisterPhoneConfirmInputSchema,
    RegisterPhoneStartInputSchema,
} from 'shared/schemas'
import {
    AuthMethodsResponseSchema,
    LoginResponseSchema,
    LogoutAllResponseSchema,
    LogoutResponseSchema,
    RegisterEmailResponseSchema,
    RegisterPhoneCompleteResponseSchema,
    RegisterPhoneConfirmResponseSchema,
    RegisterPhoneStartResponseSchema,
} from 'shared/responses'
import { authContracts } from 'shared/contracts'

import type { RouteItem, groupRouteItem } from '#vendor/types/types.js'
import type { HttpMiddlewareName } from '#app/middlewares/kernel.js'
import {
    defineAuthenticatedRoute,
    defineRoute,
    signedInRoute,
} from '#app/routing/contract-route.js'
import SignInController from './sign-in-controller.js'

// Registration, sign-in and sign-out: each route names its contract and its schemas here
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
