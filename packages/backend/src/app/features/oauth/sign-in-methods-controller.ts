import type { HttpContext } from '#vendor/types/types.js'
import { presentedSessionTokenOf } from '#app/domain/secrets.js'
import { getTypedPayload } from '#vendor/utils/validation/get-typed-payload.js'
import { mapControllerError, respond } from '#app/controllers/shared/controller-error.js'
import { auditActorFrom } from '#app/controllers/shared/audit-actor.js'
import { signInMethodsService } from '#app/features/oauth/sign-in-methods-service.js'
import { notFound, type AppError } from '#app/services/shared/errors.js'
import { OAuthAccountId, type UserId } from '#app/domain/ids.js'
import type { UnlinkSignInMethodInput } from 'shared/schemas'
import type { GetSignInMethodsResponse, UnlinkSignInMethodResponse } from 'shared/responses'

// The sign-in methods linked to the signed-in account; the handlers get its id from signedInRoute
// (routes.ts).
const signInMethodNotFound = (): AppError => notFound('SignInMethod', 'Sign-in method not found')

export default {
    list: async (context: HttpContext, userId: UserId): Promise<GetSignInMethodsResponse> => {
        const result = await signInMethodsService.list(userId)
        return respond(context, result, (value) => ({ status: 'success' as const, ...value }))
    },

    unlink: async (
        context: HttpContext<UnlinkSignInMethodInput>,
        userId: UserId,
    ): Promise<UnlinkSignInMethodResponse> => {
        // The schema has refused anything that is not an id (422); parsing again keeps the bigint
        // bound here too, so the service never sees a value PostgreSQL cannot hold.
        const linkId = OAuthAccountId.parse(getTypedPayload(context).id)
        if (linkId === null) return mapControllerError(context, signInMethodNotFound())
        const result = await signInMethodsService.unlink(userId, {
            linkId,
            presentedSessionToken: presentedSessionTokenOf(context.auth.getPresentedUserToken()),
            sessionAuth: context.session.sessionInfo?.data.auth,
            sessionStored: () => context.session.isStored(),
            actor: auditActorFrom(context),
        })
        return respond(context, result, () => ({ status: 'success' as const }))
    },
}
