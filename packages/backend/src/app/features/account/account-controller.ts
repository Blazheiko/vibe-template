import type { HttpContext } from '#vendor/types/types.js'
import { presentedSessionTokenOf } from '#app/shared/domain/secrets.js'
import type { UserId } from '#app/shared/domain/ids.js'
import { getTypedPayload } from '#vendor/validation/get-typed-payload.js'
import { mapControllerError, respond } from '#app/shared/errors/controller-error.js'
import { notFound } from '#app/shared/errors/errors.js'
import { userRoleService } from '#app/shared/user/user-role-service.js'
import { accountService } from './account-service.js'
import type { UpdateProfileInput } from 'shared/schemas'
import type { GetAccessResponse, GetProfileResponse, UpdateProfileResponse } from 'shared/responses'

export default {
    getProfile: async (context: HttpContext, userId: UserId): Promise<GetProfileResponse> => {
        const result = await accountService.getProfile(userId)
        return respond(context, result, (profile) => ({ status: 'success', profile }))
    },

    /** The role of the signed-in user, from the database. */
    getAccess: async (context: HttpContext, userId: UserId): Promise<GetAccessResponse> => {
        const role = await userRoleService.findRole(userId)
        if (role === undefined) {
            return mapControllerError(context, notFound('User', 'User not found'))
        }
        return { status: 'success', role }
    },

    // #region update-profile
    updateProfile: async (
        context: HttpContext<UpdateProfileInput>,
        userId: UserId,
    ): Promise<UpdateProfileResponse> => {
        const result = await accountService.updateProfile(
            userId,
            getTypedPayload(context),
            presentedSessionTokenOf(context.auth.getPresentedUserToken()),
            () => context.session.isStored(),
        )
        return respond(context, result, (profile) => ({ status: 'success', profile }))
    },
    // #endregion update-profile
}
