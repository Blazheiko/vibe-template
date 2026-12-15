import { type } from '@arktype/type'
import { EntityIdSchema } from '../brands/ids.js'
import { IsoDateTimeSchema } from '../brands/wire.js'
import type { WithCanonicalError } from './error-response.js'
import { cursorPageSchema } from './cursor-page.js'

export const AdminOnlineHistoryListItemSchema = type({
    id: EntityIdSchema,
    userId: EntityIdSchema,
    name: 'string',
    email: 'string',
    appType: "'web' | 'pwa' | null",
    connectedAt: IsoDateTimeSchema,
    disconnectedAt: IsoDateTimeSchema.or('null'),
    connectionDurationMs: 'number | null',
    closeCode: 'number | null',
    isFirstConnection: 'boolean',
    isLastConnection: 'boolean | null',
    userAgent: 'string | null',
    ipAddress: 'string | null',
})
export type AdminOnlineHistoryListItem = typeof AdminOnlineHistoryListItemSchema.infer

/** A cursor page of connections, newest first; `total` counts every match of the filters. */
export const AdminOnlineHistoryListResponseSchema = cursorPageSchema(
    AdminOnlineHistoryListItemSchema,
    { total: 'number' },
)
export type AdminOnlineHistoryListResponse = WithCanonicalError<
    typeof AdminOnlineHistoryListResponseSchema.infer
>
