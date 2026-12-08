import type { HttpContext } from '#vendor/types/types.js'
import { getTypedPayload } from '#vendor/utils/validation/get-typed-payload.js'
import { respond } from '#app/controllers/shared/controller-error.js'
import type { EmptyFormInput, MfaVerifyInput } from 'shared/schemas'
import type {
    LoginResponse,
    MfaStateResponse,
    PasskeyChallengeResponse,
    WebAuthnRequestOptions,
} from 'shared/responses'
import {
    completeSecondStep,
    secondStepPasskeyOptions,
    secondStepState,
} from './mfa-sign-in-service.js'

// The second sign-in step: no signed-in user yet, only the ticket cookie of the first step.
export default {
    /** The second sign-in step against the ticket cookie. */
    mfaVerify: async (context: HttpContext<MfaVerifyInput>): Promise<LoginResponse> => {
        const payload = getTypedPayload(context)
        const result = await completeSecondStep(
            { auth: context.auth, session: context.session },
            payload,
            { requestId: context.requestId, logger: context.logger },
        )
        return respond(context, result)
    },

    /** Whether this browser holds a second step (the sign-in page after a reload). */
    mfaState: async (context: HttpContext<EmptyFormInput>): Promise<MfaStateResponse> => {
        const result = await secondStepState({ auth: context.auth, session: context.session })
        return respond(context, result)
    },

    /** The options of a passkey signature as the second sign-in step. */
    mfaWebauthnOptions: async (
        context: HttpContext<EmptyFormInput>,
    ): Promise<PasskeyChallengeResponse> => {
        const result = await secondStepPasskeyOptions({
            auth: context.auth,
            session: context.session,
        })
        return respond(context, result, (value) => ({
            status: 'success' as const,
            options: value.options as WebAuthnRequestOptions,
        }))
    },
}
