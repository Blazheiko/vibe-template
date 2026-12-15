import { Result } from 'better-result'
import type { Cursor } from 'shared/brand'
import { asCursor } from '#app/shared/domain/wire.js'
import {
    AUDIT_ACTIONS,
    auditActionsOfGroup,
    type AuditAction,
    type AuditGroup,
    type AuditTargetType,
} from 'shared/audit'
import type { AuditEvent, CursorPage } from 'shared/responses'
import { decodeCursor, encodeCursor, takePage } from '#vendor/utils/db/keyset.js'

import {
    auditEventsRepository,
    type AuditEventCursor,
    type AuditEventFilters,
} from '#app/shared/audit/audit-events-repository.js'
import { userRepository } from '#app/shared/user/user-repository.js'
import { badRequest, forbidden, type AppResult } from '#app/shared/errors/errors.js'
import { auditEventTransformer } from './audit-event-transformer.js'
import { type UserId, AuditEventId } from '#app/shared/domain/ids.js'

/** The cursor format of the audit log: its tag, `occurred_at` as PostgreSQL printed it, the id. */
const AUDIT_CURSOR_FORMAT = 'audit-events.v1'

const OCCURRED_AT_TEXT = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?$/

/** The cursor of the page after `position`. */
export function auditCursorOf(position: AuditEventCursor): Cursor {
    return asCursor(encodeCursor(AUDIT_CURSOR_FORMAT, [position.occurredAt, String(position.id)]))
}

/** Whether `text` (`YYYY-MM-DD HH:MM:SS[.ffffff]`) names a real instant, not one Date would roll over. */
function isCalendarTimestamp(text: string): boolean {
    const [date = '', time = ''] = text.split(' ')
    const [year, month, day] = date.split('-').map(Number)
    const [hours, minutes, seconds] = time.split(':').map((part) => Math.floor(Number(part)))
    if (
        year === undefined ||
        month === undefined ||
        day === undefined ||
        hours === undefined ||
        minutes === undefined ||
        seconds === undefined
    ) {
        return false
    }
    if (hours > 23 || minutes > 59 || seconds > 59) return false
    const at = new Date(Date.UTC(year, month - 1, day))
    // Date.UTC(2026, 1, 30) is March 2: a day that does not exist comes back as another one.
    return at.getUTCFullYear() === year && at.getUTCMonth() === month - 1 && at.getUTCDate() === day
}

/** The position the parts of a cursor name, or null when they are not a real one. */
function auditPositionOf(parts: readonly string[]): AuditEventCursor | null {
    const [occurredAt, id, ...rest] = parts
    if (rest.length > 0 || occurredAt === undefined || id === undefined) return null
    if (!OCCURRED_AT_TEXT.test(occurredAt)) return null
    // A real timestamp and an id PostgreSQL can hold: anything else would come back as a 500.
    const eventId = AuditEventId.parse(id)
    if (eventId === null || !isCalendarTimestamp(occurredAt)) return null
    return { occurredAt, id: eventId }
}

/** The position a cursor names, or null when it is not one this service made. */
export function auditPositionOfCursor(text: string): AuditEventCursor | null {
    return decodeCursor(text, AUDIT_CURSOR_FORMAT, auditPositionOf)
}

export interface AuditEventsQuery {
    actions?: readonly AuditAction[]
    group?: AuditGroup
    actorUserId?: UserId
    targetUserId?: UserId
    targetType?: AuditTargetType
    targetId?: string
    requestId?: string
    from?: Date
    to?: Date
    cursor?: string
    /** The page size; the query schema bounds it. */
    limit: number
}

/** The actions a query asks for: those listed, of the group, or both at once. */
function actionsOf(query: AuditEventsQuery): readonly AuditAction[] | undefined {
    const ofGroup = query.group === undefined ? undefined : auditActionsOfGroup(query.group)
    if (query.actions === undefined) return ofGroup
    if (ofGroup === undefined) return query.actions
    return query.actions.filter((action) => AUDIT_ACTIONS[action].group === query.group)
}

/**
 * What the reader may see: `all` with `audit.read`; `account` with only
 * `audit.read.account` — the sign-in and session events of user accounts.
 */
export type AuditReadScope = 'all' | 'account'

export const ACCOUNT_AUDIT_GROUPS: readonly AuditGroup[] = ['sign-in', 'sessions']
const ACCOUNT_AUDIT_ACTIONS: ReadonlySet<AuditAction> = new Set(
    ACCOUNT_AUDIT_GROUPS.flatMap((group) => auditActionsOfGroup(group)),
)

/**
 * The account scope checks every explicit filter before anything else: a group, any one action
 * or a target type outside it is a 403, so a forbidden action never just drops out after the
 * intersection with the group.
 */
function accountScopeAllows(query: AuditEventsQuery): boolean {
    if (query.group !== undefined && !ACCOUNT_AUDIT_GROUPS.includes(query.group)) return false
    if (query.actions?.some((action) => !ACCOUNT_AUDIT_ACTIONS.has(action)) === true) return false
    if (query.targetType !== undefined && query.targetType !== 'user') return false
    return true
}

export const auditEventsQueryService = {
    async list(
        query: AuditEventsQuery,
        scope: AuditReadScope = 'all',
    ): Promise<AppResult<CursorPage<AuditEvent>>> {
        if (scope === 'account' && !accountScopeAllows(query)) {
            return Result.err(forbidden('Access denied'))
        }
        let cursor: AuditEventCursor | null = null
        if (query.cursor !== undefined) {
            cursor = auditPositionOfCursor(query.cursor)
            if (cursor === null) return Result.err(badRequest('Invalid cursor', 'invalid_cursor'))
        }
        if (query.from !== undefined && query.to !== undefined && query.from >= query.to) {
            return Result.err(badRequest('`from` must be before `to`', 'invalid_range'))
        }
        // The account scope narrows the query itself, before the cursor and the limit, so a page
        // never holds a row it may not see and is never cut short by a filter after the read.
        const asked = actionsOf(query)
        const actions =
            scope === 'account'
                ? (asked ?? [...ACCOUNT_AUDIT_ACTIONS]).filter((action) =>
                      ACCOUNT_AUDIT_ACTIONS.has(action),
                  )
                : asked
        // A group and actions of other groups: nothing can match.
        if (actions?.length === 0) {
            return Result.ok({ items: [], nextCursor: null })
        }
        const filters: AuditEventFilters = {
            ...(actions !== undefined && { actions }),
            ...(query.actorUserId !== undefined && { actorUserId: query.actorUserId }),
            ...(query.targetUserId !== undefined && { targetUserId: query.targetUserId }),
            ...(scope === 'account'
                ? { targetType: 'user' }
                : query.targetType !== undefined && { targetType: query.targetType }),
            ...(query.targetId !== undefined && { targetId: query.targetId }),
            ...(query.requestId !== undefined && { requestId: query.requestId }),
            ...(query.from !== undefined && { from: query.from }),
            ...(query.to !== undefined && { to: query.to }),
        }

        const rows = await auditEventsRepository.list(filters, cursor, query.limit)
        const { items: page, next } = takePage(rows, query.limit, (row) => ({
            occurredAt: row.occurredAt,
            id: row.id,
        }))
        const nextCursor = next === null ? null : auditCursorOf(next)

        const ids = new Set<UserId>()
        for (const row of page) {
            if (row.actorUserId !== null) ids.add(row.actorUserId)
            if (row.targetUserId !== null) ids.add(row.targetUserId)
        }
        const names = await userRepository.findNamesByIds([...ids])

        return Result.ok({
            items: page.map((row) => auditEventTransformer.serialize(row, names)),
            nextCursor,
        })
    },
}
