import type { HttpContext } from '#vendor/types/types.js'
import { getTypedPayload } from '#vendor/utils/validation/get-typed-payload.js'
import { respond } from '#app/controllers/shared/controller-error.js'
import type { EmptyFormInput, PasskeyLoginInput } from 'shared/schemas'
import type {
    LoginResponse,
    PasskeyLoginOptionsResponse,
    WebAuthnRequestOptions,
} from 'shared/responses'
import { passkeySignIn } from './passkey-sign-in-service.js'

// The passwordless sign-in with a passkey: no signed-in user yet.
export default {
    /** The options of a passwordless sign-in. */
    passkeyOptions: async (
        context: HttpContext<EmptyFormInput>,
    ): Promise<PasskeyLoginOptionsResponse> => {
        const result = await passkeySignIn.options()
        return respond(context, result, (value) => ({
            status: 'success' as const,
            challengeId: value.challengeId,
            // The library's JSON options; the response schema checks every field of them.
            options: value.options as WebAuthnRequestOptions,
        }))
    },

    /** A sign-in with a passkey alone. */
    passkeyVerify: async (context: HttpContext<PasskeyLoginInput>): Promise<LoginResponse> => {
        const payload = getTypedPayload(context)
        const result = await passkeySignIn.verify(
            { challengeId: payload.challengeId, response: payload.response },
            {
                auth: context.auth,
                session: context.session,
                ipAddress: context.httpData.ip ?? '',
                request: { requestId: context.requestId, logger: context.logger },
            },
        )
        return respond(context, result)
    },
}
