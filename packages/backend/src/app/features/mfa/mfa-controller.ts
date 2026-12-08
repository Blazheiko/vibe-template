import type { HttpContext } from '#vendor/types/types.js'
import { presentedSessionTokenOf } from '#app/domain/secrets.js'
import { getTypedPayload } from '#vendor/utils/validation/get-typed-payload.js'
import { respond } from '#app/controllers/shared/controller-error.js'
import { auditActorFrom } from '#app/controllers/shared/audit-actor.js'
import type { TotpConfirmInput } from 'shared/schemas'
import type {
    MfaStatusResponse,
    RecoveryCodesResponse,
    TotpConfirmResponse,
    TotpDisableResponse,
    TotpSetupResponse,
} from 'shared/responses'
import type { UserId } from '#app/domain/ids.js'
import { totpService, type TotpRequest } from './totp-service.js'

// The second factors of the signed-in account.

const requestOf = (context: HttpContext, userId: UserId): TotpRequest => ({
    userId,
    session: context.session,
    presentedSessionToken: presentedSessionTokenOf(context.auth.getPresentedUserToken()),
    actor: auditActorFrom(context),
})

export default {
    status: async (context: HttpContext, userId: UserId): Promise<MfaStatusResponse> => {
        const result = await totpService.status(userId, context.session)
        return respond(context, result, (value) => ({ status: 'success' as const, ...value }))
    },

    totpSetup: async (context: HttpContext, userId: UserId): Promise<TotpSetupResponse> => {
        const result = await totpService.setup(requestOf(context, userId))
        return respond(context, result, (value) => ({ status: 'success' as const, ...value }))
    },

    totpConfirm: async (
        context: HttpContext<TotpConfirmInput>,
        userId: UserId,
    ): Promise<TotpConfirmResponse> => {
        const payload = getTypedPayload(context)
        const result = await totpService.confirm(requestOf(context, userId), {
            enrollmentId: payload.enrollmentId,
            code: payload.code,
        })
        return respond(context, result, (value) => ({ status: 'success' as const, ...value }))
    },

    totpDisable: async (context: HttpContext, userId: UserId): Promise<TotpDisableResponse> => {
        const result = await totpService.disable(requestOf(context, userId))
        return respond(context, result, (value) => ({ status: 'success' as const, ...value }))
    },

    regenerateRecoveryCodes: async (
        context: HttpContext,
        userId: UserId,
    ): Promise<RecoveryCodesResponse> => {
        const result = await totpService.regenerateRecoveryCodes(requestOf(context, userId))
        return respond(context, result, (value) => ({ status: 'success' as const, ...value }))
    },
}
