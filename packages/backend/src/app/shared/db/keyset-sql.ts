import { sql, type AnyColumn, type SQL } from 'drizzle-orm'

/**
 * The condition of the rows after a keyset position: `(a, b) < (x, y)` for a list ordered by
 * `a DESC, b DESC` (`>` with `'asc'`). Every column goes the same way; a list that mixes
 * directions writes its own condition. Each value is SQL of the column's own type (`${v}::bigint`,
 * `${text}::timestamp`), so PostgreSQL compares like with like and nothing passes through a JS Date.
 */
export function keysetAfter(
    columns: readonly AnyColumn[],
    values: readonly SQL[],
    direction: 'asc' | 'desc' = 'desc',
): SQL {
    if (columns.length === 0 || columns.length !== values.length) {
        throw new Error('keysetAfter: one value for each column, at least one')
    }
    const left = sql.join([...columns], sql`, `)
    const right = sql.join([...values], sql`, `)
    return direction === 'desc' ? sql`(${left}) < (${right})` : sql`(${left}) > (${right})`
}
