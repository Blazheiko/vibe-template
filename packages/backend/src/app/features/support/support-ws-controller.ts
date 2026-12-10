import { Result } from 'better-result'
import { UserId } from '#app/domain/ids.js'
import type { WsContext } from '#vendor/types/types.js'
import { getTypedPayload } from '#vendor/utils/validation/get-typed-payload.js'
import { supportService } from './support-service.js'
import { appErrorToPayload } from '#app/services/shared/app-error-payload.js'
import { unauthorized } from '#app/services/shared/errors.js'
import { mapWsControllerError } from '#app/controllers/shared/controller-error.js'
import type { SupportChatInput, SupportOpenChatInput } from 'shared/schemas'
import type { SupportChatResponse, SupportOpenChatResponse } from 'shared/responses'

// The WS handlers of the support chat (ws-routes.ts of this feature, ADR 0006). The answer to the
// request is the admission verdict: `ok` only once the message has been accepted (it passed the
// per-user limit and holds the user's lock). A refusal is the reply itself (429), not an `ok`
// followed by silence. What goes wrong after `ok` reaches the client as the `support_chat_error`
// event.

export default {
    openChat: async (
        context: WsContext<SupportOpenChatInput>,
    ): Promise<SupportOpenChatResponse> => {
        const { userData } = context
        // The connection's user id, read by its brand constructor.
        const userId = UserId.parse(userData?.userId)
        if (userData === null || userId === null) {
            return appErrorToPayload(unauthorized())
        }

        const payload = getTypedPayload(context)

        const admission = await supportService.admitOpenChat(userId)
        if (Result.isError(admission)) return mapWsControllerError(context, admission.error)

        void supportService.runOpenChat(
            admission.value,
            userId,
            userData.uuid,
            context.signal,
            payload.language,
        )

        return { status: 'ok' }
    },

    chat: async (context: WsContext<SupportChatInput>): Promise<SupportChatResponse> => {
        const { userData } = context
        // The connection's user id, read by its brand constructor.
        const userId = UserId.parse(userData?.userId)
        if (userData === null || userId === null) {
            return appErrorToPayload(unauthorized())
        }

        const payload = getTypedPayload(context)

        const admission = await supportService.admitChat(userId, payload.message)
        if (Result.isError(admission)) return mapWsControllerError(context, admission.error)

        void supportService.runChat(
            admission.value,
            userId,
            payload.message,
            userData.uuid,
            context.signal,
            payload.language,
            payload.clientMessageId,
        )

        return { status: 'ok' }
    },
}
