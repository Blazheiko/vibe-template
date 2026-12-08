import {
    EmptyFormInputSchema,
    PasskeyLoginInputSchema,
    PasskeyRegisterInputSchema,
    PasskeyRenameInputSchema,
} from 'shared/schemas'
import {
    LoginResponseSchema,
    PasskeyDeleteResponseSchema,
    PasskeyListResponseSchema,
    PasskeyLoginOptionsResponseSchema,
    PasskeyOptionsResponseSchema,
    PasskeyRegisterResponseSchema,
    PasskeyRenameResponseSchema,
} from 'shared/responses'
import { authContracts, passkeyContracts } from 'shared/contracts'

import type { groupRouteItem } from '#vendor/types/types.js'
import type { HttpMiddlewareName } from '#app/middlewares/kernel.js'
import {
    authenticatedGroup,
    defineAuthenticatedRoute,
    defineRoute,
} from '#app/routing/contract-route.js'
import PasskeyController from './passkey-controller.js'
import PasskeySignInController from './passkey-sign-in-controller.js'

// Passkeys: each route names its contract and its schemas here
// (docs/adr/0005-route-contracts.md, "Схеми біля маршруту"). The sign-in with a passkey needs no
// signed-in user; the passkeys of the account do.

export const passkeySignInRoutes: groupRouteItem<HttpMiddlewareName> = {
    group: [
        defineRoute({
            contract: authContracts.passkeyOptions,
            schemas: {
                body: EmptyFormInputSchema,
                response: PasskeyLoginOptionsResponseSchema,
            },
            handler: PasskeySignInController.passkeyOptions,
            description: 'Options of a passwordless sign-in with a passkey',
        }),
        defineRoute({
            contract: authContracts.passkeyVerify,
            schemas: { body: PasskeyLoginInputSchema, response: LoginResponseSchema },
            handler: PasskeySignInController.passkeyVerify,
            description: 'Sign in with a passkey alone: a full, level-2 sign-in',
        }),
    ],
    // The sign-in page asks for passkey options for its autofill; they must not
    // spend the budget of the password sign-in. verify keeps the login IP budget.
    description: 'Passkey sign-in routes',
    middlewares: ['session_web', 'csrf_guard'],
    prefix: 'auth/passkey',
    rateLimit: { windowMs: 60_000, maxRequests: 30 },
}

export const passkeyRoutes = authenticatedGroup({
    group: [
        defineAuthenticatedRoute({
            contract: passkeyContracts.list,
            schemas: { response: PasskeyListResponseSchema },
            handler: PasskeyController.list,
            allowInRecovery: true,
            description: 'Passkeys of the current user',
        }),
        defineAuthenticatedRoute({
            contract: passkeyContracts.registerOptions,
            schemas: { body: EmptyFormInputSchema, response: PasskeyOptionsResponseSchema },
            handler: PasskeyController.registerOptions,
            allowInRecovery: true,
            description:
                'Options of a new passkey (needs a fresh proof); the challenge stays in this session',
        }),
        defineAuthenticatedRoute({
            contract: passkeyContracts.register,
            schemas: { body: PasskeyRegisterInputSchema, response: PasskeyRegisterResponseSchema },
            handler: PasskeyController.register,
            allowInRecovery: true,
            description: 'Store the new passkey; idempotent by the enrollment id',
        }),
        defineAuthenticatedRoute({
            contract: passkeyContracts.rename,
            schemas: { body: PasskeyRenameInputSchema, response: PasskeyRenameResponseSchema },
            handler: PasskeyController.rename,
            description: 'Rename a passkey of the current user',
        }),
        defineAuthenticatedRoute({
            contract: passkeyContracts.remove,
            schemas: { response: PasskeyDeleteResponseSchema },
            handler: PasskeyController.remove,
            allowInRecovery: true,
            description: 'Remove a passkey (needs a fresh second factor; keeps the last way in)',
        }),
    ],
    description: 'Passkeys of the account',
    middlewares: ['session_web', 'csrf_guard'],
    prefix: 'account/passkeys',
    rateLimit: { windowMs: 60_000, maxRequests: 20 },
})
