import { llmUsageQueryService, type TextFilter } from './llm-usage-query-service.js'
import type { HttpContext } from '#vendor/types/types.js'
import { toIsoDateTime } from 'shared/brand'
import { mapControllerError } from '#app/shared/errors/controller-error.js'
import { UserId, toEntityId } from '#app/shared/domain/ids.js'
import { badRequest } from '#app/shared/errors/errors.js'
import type { LlmTextUsageQuery } from 'shared/schemas'
import type { GetTextUsageResponse, GetUsageStatsResponse } from 'shared'

/**
 * The filter of the query, or null when `userId` is given and is not an id. An empty
 * `userId` means no filter, as in the admin user list; anything else that is not the canonical id
 * of a row (`abc`, ` 1`, `0x10`) is a bad request instead of a silently dropped filter.
 */
function buildTextFilter(query: LlmTextUsageQuery): TextFilter | null {
    const filter: TextFilter = {}
    if (query.userId !== undefined && query.userId !== '') {
        const userId = UserId.parse(query.userId)
        if (userId === null) return null
        filter.userId = userId
    }
    if (query.dateFrom !== undefined) {
        filter.dateFrom = query.dateFrom
    }
    if (query.dateTo !== undefined) {
        filter.dateTo = query.dateTo
    }
    if (query.feature !== undefined) {
        filter.feature = query.feature
    }
    return filter
}

export default {
    getTextUsage: async (
        context: HttpContext<unknown, LlmTextUsageQuery>,
        _userId: UserId,
    ): Promise<GetTextUsageResponse> => {
        const { page, limit } = context.httpData.query
        const offset = (page - 1) * limit
        const filter = buildTextFilter(context.httpData.query)
        if (filter === null) {
            return mapControllerError(context, badRequest('userId must be a numeric string'))
        }

        const { rows, total } = await llmUsageQueryService.getTextUsage({ limit, offset, filter })

        const serialized = rows.map((r) => ({
            id: toEntityId(r.id),
            userId: r.userId === null ? null : toEntityId(r.userId),
            model: r.model,
            feature: r.feature,
            // '' means the text is not kept: answered as "no text", not as an
            // empty prompt. The hash and the length are there for rows written since.
            finalPrompt: r.finalPrompt === '' ? null : r.finalPrompt,
            promptSha256: r.promptSha256,
            promptChars: r.promptChars,
            promptTokens: r.promptTokens,
            completionTokens: r.completionTokens,
            totalTokens: r.totalTokens,
            status: r.status,
            tokensEstimated: r.tokensEstimated,
            createdAt: toIsoDateTime(r.createdAt),
        }))

        return { status: 'success', data: { rows: serialized, total, page, limit } }
    },

    getStats: async (_context: HttpContext, _userId: UserId): Promise<GetUsageStatsResponse> => {
        const { text } = await llmUsageQueryService.getStats()
        return { status: 'success', data: { text } }
    },
}
