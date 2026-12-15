import { type } from '@arktype/type'
import { AUDIT_ACTION_NAMES, AUDIT_GROUPS, AUDIT_TARGET_TYPES } from '../../audit/audit-actions.js'
import { EntityIdStringSchema } from '../../brands/ids.js'
import { MAX_PAGE_LIMIT, cursorPageQueryFields } from './common.js'
import type { QueryInputOf } from './types.js'

/** The page of the audit log when the query names no `limit`. */
export const AUDIT_EVENTS_PAGE_SIZE = 50

/** Most `action` values one request may filter by: every action of the catalog. */
export const AUDIT_ACTION_FILTER_MAX = AUDIT_ACTION_NAMES.length

/** The query key that repeats: `?action=a&action=b`. */
export const AUDIT_EVENTS_QUERY_ARRAYS = ['action'] as const

// The filters of GET /admin/audit-events. `from` and `to` are ISO 8601 with up to
// millisecond precision: `occurred_at >= from` and `occurred_at < to`.
export const AdminAuditEventsQuerySchema = type({
    'action?': type
        .enumerated(...AUDIT_ACTION_NAMES)
        .array()
        .atLeastLength(1)
        .atMostLength(AUDIT_ACTION_FILTER_MAX),
    'group?': type.enumerated(...AUDIT_GROUPS),
    'actorUserId?': EntityIdStringSchema,
    'targetUserId?': EntityIdStringSchema,
    'targetType?': type.enumerated(...AUDIT_TARGET_TYPES),
    'targetId?': '1 <= string <= 64',
    'requestId?': 'string.uuid',
    'from?': 'string.date.iso.parse',
    'to?': 'string.date.iso.parse',
    ...cursorPageQueryFields({ defaultLimit: AUDIT_EVENTS_PAGE_SIZE, maxLimit: MAX_PAGE_LIMIT }),
    '+': 'reject',
})

export type AdminAuditEventsQuery = typeof AdminAuditEventsQuerySchema.infer
export type AdminAuditEventsQueryInput = QueryInputOf<typeof AdminAuditEventsQuerySchema>
