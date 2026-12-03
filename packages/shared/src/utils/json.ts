/**
 * External JSON (localStorage, Redis, a file) read into `unknown` (feat-325).
 *
 * `undefined` for a string that is not JSON, without an exception: every caller treats a broken
 * entry as a missing one. A parsed `null` or `42` comes back as is, so the caller narrows the
 * value (`typeof v === 'object' && v !== null`, a guard or a decoder) before reading a field.
 * `JSON.parse(raw) as T` is banned by the `json-boundary/no-parse-cast` lint rule (scripts/eslint-rules).
 */
export const parseJson = (raw: string): unknown => {
    try {
        return JSON.parse(raw) as unknown
    } catch {
        return undefined
    }
}
