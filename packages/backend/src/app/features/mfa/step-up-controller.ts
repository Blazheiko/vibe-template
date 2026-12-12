import type { HttpContext } from '#vendor/types/types.js'
import { presentedSessionTokenOf } from '#app/shared/domain/secrets.js'
import { getTypedPayload } from '#vendor/validation/get-typed-payload.js'
import { respond } from '#app/shared/errors/controller-error.js'
import type { EmptyFormInput, ReauthInput } from 'shared/schemas'
import type {
    PasskeyChallengeResponse,
    ReauthOptionsResponse,
    ReauthResponse,
    WebAuthnRequestOptions,
} from 'shared/responses'
import type { UserId } from '#app/shared/domain/ids.js'
import { stepUpService } from './step-up-service.js'

// The step-up of the signed-in session: a fresh proof for the actions of the proof matrix.
export default {
    /** The step-up proofs this account can give. */
    reauthOptions: async (
        context: HttpContext<EmptyFormInput>,
        userId: UserId,
    ): Promise<ReauthOptionsResponse> => {
        const result = await stepUpService.options({
            userId,
            session: context.session,
            presentedSessionToken: presentedSessionTokenOf(context.auth.getPresentedUserToken()),
        })
        return respond(context, result, (value) => ({ status: 'success' as const, ...value }))
    },

    /** A step-up of this session. */
    reauth: async (context: HttpContext<ReauthInput>, userId: UserId): Promise<ReauthResponse> => {
        const payload = getTypedPayload(context)
        const result = await stepUpService.reauth(
            {
                userId,
                session: context.session,
                presentedSessionToken: presentedSessionTokenOf(
                    context.auth.getPresentedUserToken(),
                ),
                request: { requestId: context.requestId, logger: context.logger },
            },
            {
                proof: payload.proof,
                ...(payload.password !== undefined ? { password: payload.password } : {}),
                ...(payload.code !== undefined ? { code: payload.code } : {}),
                ...(payload.response !== undefined ? { response: payload.response } : {}),
            },
        )
        return respond(context, result, () => ({ status: 'success' as const }))
    },

    /** The options of a passkey signature as a step-up of this session. */
    reauthWebauthnOptions: async (
        context: HttpContext<EmptyFormInput>,
        userId: UserId,
    ): Promise<PasskeyChallengeResponse> => {
        const result = await stepUpService.passkeyOptions({
            userId,
            session: context.session,
            presentedSessionToken: presentedSessionTokenOf(context.auth.getPresentedUserToken()),
        })
        return respond(context, result, (value) => ({
            status: 'success' as const,
            options: value.options as WebAuthnRequestOptions,
        }))
    },
}
