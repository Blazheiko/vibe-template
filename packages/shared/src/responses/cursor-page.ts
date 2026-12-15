import { type } from '@arktype/type'
import type { Cursor } from '../brands/wire.js'
import { CursorSchema } from '../brands/wire.js'
import { CanonicalErrorResponseSchema } from './error-response.js'

/**
 * The core every cursor page shares. `nextCursor` null: the list is exhausted. Not null: ask
 * again with it, even when `items` is shorter than the limit or empty; a client stops on null only.
 * A list adds its own fields next to these (`total`, `unreadCount`, `current`).
 */
export interface CursorPage<T> {
    items: T[]
    nextCursor: Cursor | null
}

const NextCursorSchema = CursorSchema.or('null')

type CursorPageDefinition<item, extra> = [
    [{ status: "'success'"; items: [item, '[]']; nextCursor: typeof NextCursorSchema }, '&', extra],
    '|',
    typeof CanonicalErrorResponseSchema,
]

/**
 * The response schema of a cursor page: `{ status: 'success', items, nextCursor }` with the
 * fields of `extra`, or the canonical error.
 */
export const cursorPageSchema = <const item, const extra = object>(
    item: type.validate<item>,
    extra?: type.validate<extra>,
): type.instantiate<CursorPageDefinition<item, extra>> =>
    // ArkType's pattern for a generic schema: the parameters are validated and the result is
    // inferred from the definition above; type.raw builds the same definition at run time.
    type.raw([
        [
            { status: "'success'", items: [item, '[]'], nextCursor: NextCursorSchema },
            '&',
            extra ?? {},
        ],
        '|',
        CanonicalErrorResponseSchema,
    ]) as never
