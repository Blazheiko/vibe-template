import { parseJson } from 'shared/utils'

// The cursor of a keyset page: `<version>.<payload>`, the payload base64url of a JSON array of
// the key parts of the last row of the page, as text (so no precision is lost: a bigint, a
// PostgreSQL timestamp with microseconds). The cursor is opaque to the client; only the list that
// made it reads it back, through decodeCursor. Pure functions: no database, no application code.

const VERSION = /^v[1-9]\d{0,3}$/
const BASE64URL = /^[\w-]+$/

/**
 * The cursor of the position after `parts`. `version` (`v1`, `v2`…) names the format of the
 * parts: a list that changes them changes its version, so an older cursor no longer decodes.
 */
export function encodeCursor(version: string, parts: readonly string[]): string {
    if (!VERSION.test(version)) throw new Error(`Invalid cursor version: ${version}`)
    return `${version}.${Buffer.from(JSON.stringify(parts), 'utf8').toString('base64url')}`
}

/**
 * The position a cursor names, or null on any deviation: another version or none, a payload that
 * is not canonical base64url of a JSON array of strings, or parts `parse` refuses.
 */
export function decodeCursor<T>(
    text: string,
    version: string,
    parse: (parts: readonly string[]) => T | null,
): T | null {
    const prefix = `${version}.`
    if (!text.startsWith(prefix)) return null
    const payload = text.slice(prefix.length)
    if (!BASE64URL.test(payload)) return null
    const json = Buffer.from(payload, 'base64url').toString('utf8')
    // A round trip proves the payload is the canonical base64url of that text.
    if (Buffer.from(json, 'utf8').toString('base64url') !== payload) return null
    const parts = parseJson(json)
    if (!Array.isArray(parts) || parts.length === 0) return null
    const strings: string[] = []
    for (const part of parts) {
        if (typeof part !== 'string') return null
        strings.push(part)
    }
    return parse(strings)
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
