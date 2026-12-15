import { type } from '@arktype/type'
import { CursorQuerySchema } from './common.js'
import type { QueryInputOf } from './types.js'

// The `nextCursor` of the previous page. No `limit`: a page is bounded by the server's page size
// and by how many members of the session index one request may scan.
export const ListSessionsQuerySchema = type({
    'cursor?': CursorQuerySchema,
})

export type ListSessionsQuery = typeof ListSessionsQuerySchema.infer
export type ListSessionsQueryInput = QueryInputOf<typeof ListSessionsQuerySchema>
