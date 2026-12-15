import {
    EmptyFormInputSchema,
    OAuthCallbackQuerySchema,
    OAuthLinkConfirmInputSchema,
    OAuthRedirectQuerySchema,
    UnlinkSignInMethodInputSchema,
} from 'shared/schemas'
import {
    EmailLinkResendResponseSchema,
    GetSignInMethodsResponseSchema,
    OAuthCallbackResponseSchema,
    OAuthLinkConfirmResponseSchema,
    OAuthProvidersResponseSchema,
    OAuthRedirectResponseSchema,
    UnlinkSignInMethodResponseSchema,
} from 'shared/responses'
import { authContracts, oauthContracts as contracts } from 'shared/contracts'

import type { RateLimit } from '#vendor/types/types.js'
import type { HttpRouteList } from '#app/http/kernel.js'
import {
    authenticatedGroup,
    defineAuthenticatedRoute,
    defineRoute,
} from '#app/http/contract-route.js'
import OAuthController from './oauth-controller.js'
import SignInMethodsController from './sign-in-methods-controller.js'

// The rate limit of every OAuth route. A limit is counted per client, method and URL of a route,
// never per group (vendor/utils/rate-limit/http-rate-limit.ts), so the two groups below give
// each route the budget it would have in one group.
const OAUTH_RATE_LIMIT: RateLimit = { windowMs: 60_000, maxRequests: 20 }

// OAuth sign-in: each route names its contract and its schemas here
// (docs/adr/0005-route-contracts.md, "Схеми біля маршруту"). The sign-in, the callback and the
// mailed link need no signed-in user; resending the address link does.
export const oauthRoutes: HttpRouteList = [
    {
        group: [
            defineRoute({
                contract: contracts.providers,
                schemas: { response: OAuthProvidersResponseSchema },
                handler: OAuthController.providers,
                description: 'OAuth providers configured on the backend',
            }),
            defineRoute({
                contract: contracts.redirect,
                schemas: { query: OAuthRedirectQuerySchema, response: OAuthRedirectResponseSchema },
                handler: OAuthController.redirect,
                successStatus: 302,
                description: 'Redirect to OAuth provider',
            }),
            defineRoute({
                contract: contracts.callback,
                schemas: { query: OAuthCallbackQuerySchema, response: OAuthCallbackResponseSchema },
                handler: OAuthController.callback,
                successStatus: 302,
                // The provider forms the query: keys beyond the schema are dropped, not refused.
                queryAllowExtra: true,
                description: 'OAuth provider callback',
            }),
            defineRoute({
                contract: contracts.confirmLink,
                schemas: {
                    body: OAuthLinkConfirmInputSchema,
                    response: OAuthLinkConfirmResponseSchema,
                },
                handler: OAuthController.confirmLink,
                description: 'Confirm a mailed OAuth link in the browser that started the sign-in',
            }),
        ],
        description: 'OAuth routes',
        middlewares: ['session_web', 'csrf_guard'],
        prefix: 'auth/oauth',
        rateLimit: OAUTH_RATE_LIMIT,
    },
    authenticatedGroup({
        group: [
            defineAuthenticatedRoute({
                contract: contracts.resendEmailLink,
                schemas: { body: EmptyFormInputSchema, response: EmailLinkResendResponseSchema },
                handler: OAuthController.resendEmailLink,
                description: 'Send again the link confirming the address of an OAuth account',
            }),
        ],
        description: 'OAuth routes of the signed-in user',
        middlewares: ['session_web', 'csrf_guard'],
        prefix: 'auth/oauth',
        rateLimit: OAUTH_RATE_LIMIT,
    }),
    // The OAuth links of the signed-in account (`/auth/sign-in-methods`): session, CSRF and the
    // limit of the `auth` group they share the prefix with, 10/min per route.
    authenticatedGroup({
        group: [
            defineAuthenticatedRoute({
                contract: authContracts.signInMethods,
                schemas: { response: GetSignInMethodsResponseSchema },
                handler: SignInMethodsController.list,
                description: 'List the sign-in methods linked to the current account',
            }),
            defineAuthenticatedRoute({
                contract: authContracts.unlinkSignInMethod,
                schemas: {
                    body: UnlinkSignInMethodInputSchema,
                    response: UnlinkSignInMethodResponseSchema,
                },
                handler: SignInMethodsController.unlink,
                description: 'Remove a linked sign-in method from the current account',
            }),
        ],
        description: 'Sign-in methods of the signed-in user',
        middlewares: ['session_web', 'csrf_guard'],
        prefix: 'auth',
        rateLimit: { windowMs: 60_000, maxRequests: 10 },
    }),
]
