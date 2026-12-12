import type { EmptyFormInput } from 'shared/schemas'
import type { DeleteAvatarResponse, UploadAvatarResponse } from 'shared/responses'

import type { HttpContext } from '#vendor/types/types.js'
import { presentedSessionTokenOf } from '#app/shared/domain/secrets.js'
import type { UserId } from '#app/shared/domain/ids.js'
import { respond } from '#app/shared/errors/controller-error.js'
import { avatarService } from './avatar-service.js'

// The avatar of the signed-in user. The handlers belong to an authenticated group: each gets the
// user id. The answers carry `status: 'ok'`, so they are built here, not by fromResult.

export default {
    uploadAvatar: async (
        context: HttpContext<EmptyFormInput>,
        userId: UserId,
    ): Promise<UploadAvatarResponse> => {
        const file = context.httpData.files?.get('avatar')
        const result = await avatarService.uploadAvatar(
            userId,
            file,
            presentedSessionTokenOf(context.auth.getPresentedUserToken()),
        )
        return respond(context, result, (value) => ({ status: 'ok' as const, user: value.user }))
    },

    deleteAvatar: async (context: HttpContext, userId: UserId): Promise<DeleteAvatarResponse> => {
        const result = await avatarService.deleteAvatar(
            userId,
            presentedSessionTokenOf(context.auth.getPresentedUserToken()),
        )
        return respond(context, result, (value) => ({ status: 'ok' as const, user: value.user }))
    },
}
