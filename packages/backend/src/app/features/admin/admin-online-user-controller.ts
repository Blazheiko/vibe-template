import { adminOnlineUsersService } from './admin-online-users-service.js'
import { mapControllerError } from '#app/controllers/shared/controller-error.js'
import { badRequest, notFound } from '#app/services/shared/errors.js'
import type { HttpContext } from '#vendor/types/types.js'
import type { ParamsOf } from '#vendor/routing/contract-types.js'
import type { adminContracts } from 'shared/contracts'
import type { AdminOnlineUserDetailResponse, AdminOnlineUserListResponse } from 'shared/responses'
import { UserId } from '#app/domain/ids.js'

export default {
    list: async (_context: HttpContext, _userId: UserId): Promise<AdminOnlineUserListResponse> => {
        const items = await adminOnlineUsersService.listOnlineUsers()
        return {
            status: 'success',
            items,
            total: items.length,
        }
    },

    getById: async (
        context: HttpContext<unknown, null, ParamsOf<typeof adminContracts.onlineUser>>,
        _userId: UserId,
    ): Promise<AdminOnlineUserDetailResponse> => {
        const id = UserId.parse(context.httpData.params.id)
        if (id === null) {
            return mapControllerError(context, badRequest('Invalid user id'))
        }

        const user = await adminOnlineUsersService.getOnlineUserDetail(id)
        if (user === undefined) {
            return mapControllerError(context, notFound('User', 'User not found'))
        }

        return {
            status: 'success',
            user,
        }
    },
}
