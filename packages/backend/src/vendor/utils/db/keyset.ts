import { parseJson } from 'shared/utils'

// The cursor of a keyset page: `<version>.<payload>`, the payload base64url of a JSON array: the
// tag of the list that made it, then the key parts of the last row of the page, as text (so no
// precision is lost: a bigint, a PostgreSQL timestamp with microseconds). The cursor is opaque to
// the client; only the list that made it reads it back, through decodeCursor: the tag keeps a
// cursor of one list from positioning another. Pure functions: no database, no application code.

/** `<list>.<version>`: the tag of the list (`notifications`) and the version of its parts (`v1`). */
const FORMAT = /^([a-z][a-z0-9-]{0,39})\.(v[1-9]\d{0,3})$/
const BASE64URL = /^[\w-]+$/

function formatOf(format: string): { list: string; version: string } {
    const match = FORMAT.exec(format)
    if (match?.[1] === undefined || match[2] === undefined) {
        throw new Error(`Invalid cursor format: ${format}`)
    }
    return { list: match[1], version: match[2] }
}

/**
 * The cursor of the position after `parts`. `format` is `<list>.<version>`
 * (`notifications.v1`): each list has its own tag, and a list that changes its parts changes its
 * version, so a cursor of another list or an older one no longer decodes. A key has at least one
 * part: decodeCursor refuses a cursor without parts, so making one throws instead.
 */
export function encodeCursor(format: string, parts: readonly string[]): string {
    const { list, version } = formatOf(format)
    if (parts.length === 0) throw new Error(`A cursor of ${format} needs at least one key part`)
    const payload = Buffer.from(JSON.stringify([list, ...parts]), 'utf8').toString('base64url')
    return `${version}.${payload}`
}

/**
 * The position a cursor names, or null on any deviation: another version or none, a payload that
 * is not canonical base64url of a JSON array of strings, the tag of another list, or parts `parse`
 * refuses.
 */
export function decodeCursor<T>(
    text: string,
    format: string,
    parse: (parts: readonly string[]) => T | null,
): T | null {
    const { list, version } = formatOf(format)
    const prefix = `${version}.`
    if (!text.startsWith(prefix)) return null
    const payload = text.slice(prefix.length)
    if (!BASE64URL.test(payload)) return null
    const json = Buffer.from(payload, 'base64url').toString('utf8')
    // A round trip proves the payload is the canonical base64url of that text.
    if (Buffer.from(json, 'utf8').toString('base64url') !== payload) return null
    const parsed = parseJson(json)
    if (!Array.isArray(parsed)) return null
    const strings: string[] = []
    for (const part of parsed) {
        if (typeof part !== 'string') return null
        strings.push(part)
    }
    const [tag, ...parts] = strings
    if (tag !== list || parts.length === 0) return null
    return parse(parts)
}

/** A `parse` for decodeCursor of a key with one part (an id): exactly one part, read by `parse`. */
export function onePart<T>(
    parse: (part: string) => T | null,
): (parts: readonly string[]) => T | null {
    return (parts) => (parts.length === 1 && parts[0] !== undefined ? parse(parts[0]) : null)
}

/** One page cut from the rows a query read. */
export interface KeysetPage<R, K> {
    items: R[]
    /** The key of the last row of the page when more rows follow, else null. */
    next: K | null
}

/**
 * Cuts a page from `rows`, read in the order of the key with `limit + 1` rows at most: the extra
 * row only tells that more follow, and the next page starts after the last row kept.
 */
export function takePage<R, K>(
    rows: readonly R[],
    limit: number,
    keyOf: (row: R) => K,
): KeysetPage<R, K> {
    const items = rows.slice(0, limit)
    const last = items.at(-1)
    return { items, next: rows.length > limit && last !== undefined ? keyOf(last) : null }
}
