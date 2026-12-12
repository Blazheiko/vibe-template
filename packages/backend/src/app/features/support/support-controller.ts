import type { HttpContext } from '#vendor/types/types.js'
import { SupportArticleId, SupportMessageId, type UserId } from '#app/domain/ids.js'
import type { ParamsOf } from '#vendor/routing/contract-types.js'
import type { supportContracts } from 'shared/contracts'
import { mapControllerError, respond } from '#app/controllers/shared/controller-error.js'
import { badRequest, notFound } from '#app/services/shared/errors.js'
import type {
    SupportGetChatHistoryResponse,
    SupportDeleteChatHistoryResponse,
    SupportScreenshotResponse,
} from 'shared/responses'
import { Result } from 'better-result'
import type { SupportChatHistoryQuery } from 'shared/schemas'
import { knowledgeBaseService } from './knowledge-base-service.js'
import { supportService } from './support-service.js'

export default {
    getChatHistory: async (
        context: HttpContext<unknown, SupportChatHistoryQuery>,
        userId: UserId,
    ): Promise<SupportGetChatHistoryResponse> => {
        const { before: rawBefore, limit } = context.httpData.query
        // The cursor is read by its brand here, like every id of a request; the schema
        // has already refused a value that is not a row id (422), so this is the last guard.
        const before = rawBefore === undefined ? undefined : SupportMessageId.parse(rawBefore)
        if (before === null) return mapControllerError(context, badRequest('Invalid before'))
        const result = await supportService.getChatHistory(userId, { before, limit })
        return respond(context, result, (value) => ({
            status: 'ok',
            data: value.data,
            hasMore: value.hasMore,
        }))
    },

    deleteChatHistory: async (
        context: HttpContext,
        userId: UserId,
    ): Promise<SupportDeleteChatHistoryResponse> => {
        const result = await supportService.deleteChatHistory(userId)
        return respond(context, result, () => ({ status: 'ok' }))
    },

    getScreenshot: async (
        context: HttpContext<unknown, null, ParamsOf<typeof supportContracts.screenshot>>,
        _userId: UserId,
    ): Promise<SupportScreenshotResponse> => {
        // The router fills every segment of the contract's path; an empty or non-numeric one is
        // refused here.
        const articleId = SupportArticleId.parse(context.httpData.params.articleId)
        if (articleId === null) {
            return mapControllerError(context, badRequest('Invalid articleId'))
        }

        const screenshotKeyResult = await knowledgeBaseService.getScreenshotUrl(articleId)
        if (Result.isError(screenshotKeyResult)) {
            return mapControllerError(context, screenshotKeyResult.error)
        }

        // Always a CDN_URL address: support images must come only from our own CDN.
        const url = screenshotKeyResult.value.url
        if (url === null) {
            return mapControllerError(context, notFound('Screenshot', 'Screenshot not found'))
        }

        context.responseData.status = 302
        context.responseData.setHeader('Location', url)
        return { status: 'redirect' }
    },
}
