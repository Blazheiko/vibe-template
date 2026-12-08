import {
    EmptyFormInputSchema,
    MfaVerifyInputSchema,
    PasskeyLoginInputSchema,
    PasskeyRegisterInputSchema,
    PasskeyRenameInputSchema,
    ReauthInputSchema,
    TotpConfirmInputSchema,
} from 'shared/schemas'
import {
    LoginResponseSchema,
    MfaStateResponseSchema,
    MfaStatusResponseSchema,
    PasskeyChallengeResponseSchema,
    PasskeyDeleteResponseSchema,
    PasskeyListResponseSchema,
    PasskeyLoginOptionsResponseSchema,
    PasskeyOptionsResponseSchema,
    PasskeyRegisterResponseSchema,
    PasskeyRenameResponseSchema,
    ReauthOptionsResponseSchema,
    ReauthResponseSchema,
    RecoveryCodesResponseSchema,
    TotpConfirmResponseSchema,
    TotpDisableResponseSchema,
    TotpSetupResponseSchema,
} from 'shared/responses'
import { authContracts, mfaContracts, passkeyContracts } from 'shared/contracts'

import type { RouteItem, groupRouteItem } from '#vendor/types/types.js'
import type { HttpMiddlewareName } from '#app/middlewares/kernel.js'
import {
    authenticatedGroup,
    defineAuthenticatedRoute,
    defineRoute,
    signedInRoute,
} from '#app/routing/contract-route.js'
import MfaController from './mfa-controller.js'
import MfaSignInController from './mfa-sign-in-controller.js'
import PasskeyController from './passkey-controller.js'
import PasskeySignInController from './passkey-sign-in-controller.js'
import StepUpController from './step-up-controller.js'

// MFA: each route names its contract and its schemas here
// (docs/adr/0005-route-contracts.md, "Схеми біля маршруту"). The second sign-in step and the
// sign-in with a passkey need no signed-in user; the step-up, the second factors and the passkeys
// of the account do.

// The second sign-in step, in the `auth` group of http-routes.ts (after the password sign-in):
// its session, CSRF and per-route limit are that group's.
export const mfaSignInRoutes: readonly RouteItem[] = [
    defineRoute({
        contract: authContracts.mfaVerify,
        schemas: { body: MfaVerifyInputSchema, response: LoginResponseSchema },
        handler: MfaSignInController.mfaVerify,
        description: 'Second sign-in step: TOTP or recovery code against the ticket cookie',
    }),
    defineRoute({
        contract: authContracts.mfaState,
        schemas: { body: EmptyFormInputSchema, response: MfaStateResponseSchema },
        handler: MfaSignInController.mfaState,
        description: 'Whether this browser holds a second sign-in step, after a reload',
    }),
    defineRoute({
        contract: authContracts.mfaWebauthnOptions,
        schemas: { body: EmptyFormInputSchema, response: PasskeyChallengeResponseSchema },
        handler: MfaSignInController.mfaWebauthnOptions,
        description: 'Options of a passkey as the second sign-in step',
    }),
]

// The step-up of the signed-in session, in the `auth` group of http-routes.ts (after logout):
// `auth_guard` is each route's own middleware there.
export const stepUpRoutes: readonly RouteItem[] = [
    signedInRoute(
        defineAuthenticatedRoute({
            contract: authContracts.reauthOptions,
            schemas: { body: EmptyFormInputSchema, response: ReauthOptionsResponseSchema },
            handler: StepUpController.reauthOptions,
            description: 'Step-up proofs this account can give',
        }),
    ),
    signedInRoute(
        defineAuthenticatedRoute({
            contract: authContracts.reauth,
            schemas: { body: ReauthInputSchema, response: ReauthResponseSchema },
            handler: StepUpController.reauth,
            description: 'Step-up of this session by a password, a TOTP code or a passkey',
        }),
    ),
    signedInRoute(
        defineAuthenticatedRoute({
            contract: authContracts.reauthWebauthnOptions,
            schemas: { body: EmptyFormInputSchema, response: PasskeyChallengeResponseSchema },
            handler: StepUpController.reauthWebauthnOptions,
            description: 'Options of a passkey step-up of this session',
        }),
    ),
]

export const mfaRoutes = authenticatedGroup({
    group: [
        defineAuthenticatedRoute({
            contract: mfaContracts.status,
            schemas: { response: MfaStatusResponseSchema },
            handler: MfaController.status,
            allowInRecovery: true,
            description: 'Second factors and recovery codes of the current user',
        }),
        defineAuthenticatedRoute({
            contract: mfaContracts.totpSetup,
            schemas: { body: EmptyFormInputSchema, response: TotpSetupResponseSchema },
            handler: MfaController.totpSetup,
            allowInRecovery: true,
            description:
                'Start a TOTP setup (needs a fresh proof); the secret stays in this session',
        }),
        defineAuthenticatedRoute({
            contract: mfaContracts.totpConfirm,
            schemas: { body: TotpConfirmInputSchema, response: TotpConfirmResponseSchema },
            handler: MfaController.totpConfirm,
            allowInRecovery: true,
            description:
                'Confirm the TOTP setup with a code; replaces the previous app; idempotent',
        }),
        defineAuthenticatedRoute({
            contract: mfaContracts.totpDisable,
            schemas: { response: TotpDisableResponseSchema },
            handler: MfaController.totpDisable,
            allowInRecovery: true,
            description: 'Turn the TOTP factor off (needs a fresh second factor)',
        }),
        defineAuthenticatedRoute({
            contract: mfaContracts.regenerateRecoveryCodes,
            schemas: { body: EmptyFormInputSchema, response: RecoveryCodesResponseSchema },
            handler: MfaController.regenerateRecoveryCodes,
            allowInRecovery: true,
            description: 'Issue new recovery codes; the previous ones stop working',
        }),
    ],
    description: 'Second factors of the account',
    middlewares: ['session_web', 'csrf_guard'],
    prefix: 'account/mfa',
    rateLimit: { windowMs: 60_000, maxRequests: 20 },
})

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
