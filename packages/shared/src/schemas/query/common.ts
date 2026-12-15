import { type } from '@arktype/type'

const positiveIntFromString = type('string.integer.parse').pipe(type('number > 0'))

/**
 * The largest page a list answers with; the services clamp to it as well. The bound in the
 * schema below is the same number, written out because the schema is a string literal
 * (test/contracts.test.js checks that the two agree).
 */
export const MAX_PAGE_LIMIT = 200

const limitIntFromString = type('string.integer.parse').pipe(type('0 < number <= 200'))

const dateFromString = type('string.date.parse')

export const PositiveIntFromString = positiveIntFromString
export const LimitIntFromString = limitIntFromString
export const DateFromString = dateFromString

/**
 * Offset pages (`page`, `limit`): for small lists read by page number, where a row added or
 * removed while paging may shift the pages (the usage log, the knowledge base). A list that grows
 * while it is read, or is long, pages by cursor instead (`cursorPageQueryFields`).
 */
export const OffsetPageFields = {
    page: positiveIntFromString.default('1'),
    limit: limitIntFromString.default('50'),
} as const

/** The longest cursor a query accepts. */
export const CURSOR_MAX_LENGTH = 512

/**
 * A cursor as a query carries it: only its length is checked here. Its alphabet, version prefix
 * and content are checked by the backend when it decodes it, so a malformed or outdated cursor is
 * a 400 with reason `invalid_cursor`, not a validation failure without a reason.
 */
export const CursorQuerySchema = type('1 <= string <= 512')

/**
 * The query fields of a cursor page: `cursor` (the `nextCursor` of the previous page, absent for
 * the first one) and `limit`, from 1 to `maxLimit`, `defaultLimit` when absent.
 */
export const cursorPageQueryFields = (bounds: { defaultLimit: number; maxLimit: number }) =>
    ({
        'cursor?': CursorQuerySchema,
        limit: type('string.integer.parse')
            .pipe(type('number > 0').atMost(bounds.maxLimit))
            .default(String(bounds.defaultLimit)),
    }) as const

export const DateRangeFields = {
    'dateFrom?': dateFromString,
    'dateTo?': dateFromString,
} as const
