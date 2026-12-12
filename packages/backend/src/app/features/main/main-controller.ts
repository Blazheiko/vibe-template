import type { InitResponse, UpdateWsTokenResponse } from 'shared/responses'

import type { HttpContext } from '#vendor/types/types.js'
import type { UserId } from '#app/shared/domain/ids.js'
import { respond } from '#app/shared/errors/controller-error.js'
import { mainService } from './main-service.js'

export default {
    init: async (context: HttpContext, userId: UserId): Promise<InitResponse> => {
        const result = await mainService.init(context.session.sessionInfo ?? null, userId)
        return respond(context, result, (value) => ({ status: 'ok', ...value }))
    },

    updateWsToken: async (context: HttpContext, userId: UserId): Promise<UpdateWsTokenResponse> => {
        const result = await mainService.updateWsToken(context.session.sessionInfo ?? null, userId)
        return respond(context, result, (value) => ({ status: 'ok', ...value }))
    },
}
