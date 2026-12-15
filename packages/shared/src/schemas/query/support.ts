import { type } from '@arktype/type'
import {
    SUPPORT_HISTORY_DEFAULT_PAGE_SIZE,
    SUPPORT_HISTORY_MAX_PAGE_SIZE,
} from '../../limits/index.js'
import { cursorPageQueryFields } from './common.js'
import type { QueryInputOf } from './types.js'

// GET /support/chat/history. The latest page without `cursor`; `cursor` (the `nextCursor` of the
// previous page) reads the messages older than it.
export const SupportChatHistoryQuerySchema = type({
    ...cursorPageQueryFields({
        defaultLimit: SUPPORT_HISTORY_DEFAULT_PAGE_SIZE,
        maxLimit: SUPPORT_HISTORY_MAX_PAGE_SIZE,
    }),
    '+': 'reject',
})

export type SupportChatHistoryQuery = typeof SupportChatHistoryQuerySchema.infer
export type SupportChatHistoryQueryInput = QueryInputOf<typeof SupportChatHistoryQuerySchema>
