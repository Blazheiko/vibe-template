import { type } from '@arktype/type'
import {
    DateFromString,
    MAX_PAGE_LIMIT,
    OffsetPageFields,
    cursorPageQueryFields,
} from './common.js'
import type { QueryInputOf } from './types.js'
import { RoleSchema } from '../../access/role-schema.js'

export const AdminUserListQuerySchema = type({
    'dateFrom?': DateFromString,
    'dateTo?': DateFromString,
    'userId?': 'string',
    /** Only the users with this role. */
    'role?': RoleSchema,
    ...cursorPageQueryFields({ defaultLimit: 50, maxLimit: MAX_PAGE_LIMIT }),
})

export type AdminUserListQuery = typeof AdminUserListQuerySchema.infer
export type AdminUserListQueryInput = QueryInputOf<typeof AdminUserListQuerySchema>

export const AdminOnlineHistoryListQuerySchema = type({
    'dateFrom?': DateFromString,
    'dateTo?': DateFromString,
    'userId?': 'string',
    ...cursorPageQueryFields({ defaultLimit: 50, maxLimit: MAX_PAGE_LIMIT }),
})

export type AdminOnlineHistoryListQuery = typeof AdminOnlineHistoryListQuerySchema.infer
export type AdminOnlineHistoryListQueryInput = QueryInputOf<
    typeof AdminOnlineHistoryListQuerySchema
>

export const AdminKnowledgeBaseListQuerySchema = type({
    ...OffsetPageFields,
    'category?': 'string',
})

export type AdminKnowledgeBaseListQuery = typeof AdminKnowledgeBaseListQuerySchema.infer
export type AdminKnowledgeBaseListQueryInput = QueryInputOf<
    typeof AdminKnowledgeBaseListQuerySchema
>
