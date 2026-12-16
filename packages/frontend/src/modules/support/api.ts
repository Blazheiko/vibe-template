import type { ApiResponse } from '@/utils/api-error'
import type { Cursor } from 'shared/brand'
import { getResponseMessage, hasResponseError } from '@/utils/response-normalizer'
import { isInvalidCursor } from '@/utils/cursor-page'
import { callApi } from '@/utils/api-client'
import type {
    SupportKnowledgeBaseInitJob,
    SupportKnowledgeBaseItem,
    SupportChatHistoryItem,
} from 'shared/responses'
import type {
    AdminKnowledgeBaseListQueryInput,
    SupportKnowledgeBaseCreateInput,
    SupportKnowledgeBaseUpdateInput,
} from 'shared/schemas'
import { knowledgeBaseContracts, supportContracts } from 'shared/contracts'

const isSuccessfulResponse = <T extends Record<string, unknown>>(
    response: ApiResponse<T>,
): response is { data: Exclude<T, { status: 'error' }>; error: null } =>
    response.error === null && response.data !== null && !hasResponseError(response.data)

/**
 * A message of the chat as the store keeps it: a stored message has its row id, and one shown
 * before the server stored it has a local id (`local-1`), so `id` is plain text here.
 */
export type SupportChatMessage = Omit<SupportChatHistoryItem, 'id'> & { id: string }

export type KnowledgeBaseArticle = SupportKnowledgeBaseItem

export type KnowledgeBaseInitStatus = SupportKnowledgeBaseInitJob

/** One page of the support chat history, oldest-first. */
export interface SupportHistoryPage {
    messages: SupportChatMessage[]
    /** Reads the messages older than the first of `messages`; null when there are none. */
    nextCursor: Cursor | null
}

/** The history answered that the cursor it was sent is not one it reads. */
export const INVALID_HISTORY_CURSOR = 'invalid_cursor'

export const supportApi = {
    /**
     * The latest page of the history, or the older one a `cursor` (the `nextCursor` of the
     * oldest page shown) names. `null` when it could not be read: an empty page is a real
     * answer (an empty conversation) and must not be confused with a failure.
     * INVALID_HISTORY_CURSOR when the cursor is no longer one the server reads.
     */
    getChatHistory: async (
        options: { cursor?: string; signal?: AbortSignal } = {},
    ): Promise<SupportHistoryPage | typeof INVALID_HISTORY_CURSOR | null> => {
        const { cursor, ...requestOptions } = options
        const response = await callApi(
            supportContracts.history,
            cursor === undefined ? {} : { query: { cursor } },
            requestOptions,
        )
        if (isInvalidCursor(response)) return INVALID_HISTORY_CURSOR
        if (!isSuccessfulResponse(response)) return null
        return { messages: response.data.items, nextCursor: response.data.nextCursor }
    },

    deleteChatHistory: async (): Promise<boolean> => {
        const response = await callApi(supportContracts.deleteHistory)
        return isSuccessfulResponse(response)
    },
}

export const adminKnowledgeBaseApi = {
    getAll: async (
        params?: AdminKnowledgeBaseListQueryInput,
    ): Promise<{ items: KnowledgeBaseArticle[]; total: number }> => {
        const response = await callApi(knowledgeBaseContracts.list, {
            query: { category: params?.category, page: params?.page, limit: params?.limit },
        })
        // A failure is not an empty knowledge base: the view must tell them apart.
        if (!isSuccessfulResponse(response)) {
            throw new Error(response.error?.message ?? 'Failed to load the knowledge base')
        }
        return { items: response.data.data ?? [], total: response.data.total ?? 0 }
    },

    create: async (
        payload: SupportKnowledgeBaseCreateInput,
    ): Promise<KnowledgeBaseArticle | null> => {
        const response = await callApi(knowledgeBaseContracts.create, { body: payload })
        if (!isSuccessfulResponse(response)) return null
        return response.data.data ?? null
    },

    update: async (
        id: string,
        payload: SupportKnowledgeBaseUpdateInput,
    ): Promise<KnowledgeBaseArticle | null> => {
        const response = await callApi(knowledgeBaseContracts.update, {
            params: { id },
            body: payload,
        })
        if (!isSuccessfulResponse(response)) return null
        return response.data.data ?? null
    },

    delete: async (id: string): Promise<boolean> => {
        const response = await callApi(knowledgeBaseContracts.remove, { params: { id } })
        return isSuccessfulResponse(response)
    },

    uploadScreenshot: async (id: string, file: File): Promise<KnowledgeBaseArticle | null> => {
        const response = await callApi(knowledgeBaseContracts.uploadScreenshot, {
            params: { id },
            body: { fields: {}, files: { screenshot: file } },
        })
        if (!isSuccessfulResponse(response)) return null
        return response.data.data ?? null
    },

    deleteScreenshot: async (id: string): Promise<KnowledgeBaseArticle | null> => {
        const response = await callApi(knowledgeBaseContracts.removeScreenshot, { params: { id } })
        if (!isSuccessfulResponse(response)) return null
        return response.data.data ?? null
    },

    reindex: async (id: string): Promise<boolean> => {
        const response = await callApi(knowledgeBaseContracts.reindex, {
            params: { id },
            body: {},
        })
        return isSuccessfulResponse(response)
    },

    /** `null` when the request failed; `failed` are the ids of the articles left unindexed. */
    reindexAll: async (): Promise<{ indexed: number; failed: string[] } | null> => {
        const response = await callApi(knowledgeBaseContracts.reindexAll, { body: {} })
        if (!isSuccessfulResponse(response)) return null
        return { indexed: response.data.indexed ?? 0, failed: response.data.failed ?? [] }
    },

    startInit: async (): Promise<{
        ok: boolean
        status: KnowledgeBaseInitStatus | null
        message: string | null
    }> => {
        const response = await callApi(knowledgeBaseContracts.startInit, { body: {} })
        if (!isSuccessfulResponse(response)) {
            return {
                ok: false,
                status: response.data?.data ?? null,
                message: getResponseMessage(
                    response.data,
                    response.error?.message ?? 'Failed to start initialization',
                ),
            }
        }
        return {
            ok: true,
            status: response.data.data ?? null,
            message: null,
        }
    },

    getInitStatus: async (): Promise<KnowledgeBaseInitStatus | null> => {
        const response = await callApi(knowledgeBaseContracts.initStatus)
        if (!isSuccessfulResponse(response)) return null
        return response.data.data ?? null
    },
}
