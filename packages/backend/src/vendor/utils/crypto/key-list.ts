import type { SecretKey } from './secret-box.js'

// The one format of an encryption key list in the environment (MFA_ENCRYPTION_KEYS,
// QUEUE_PAYLOAD_KEYS): `<keyId>:<base64 of 32 bytes>[,…]`. The first key encrypts, every key
// decrypts, so a rotation puts a new key first and keeps the old ones.

const KEY_ID_PATTERN = /^[A-Za-z0-9_-]{1,16}$/
export const KEY_BYTES = 32
/** The longest key id the parser accepts. */
export const MAX_KEY_ID_LENGTH = 16

export interface ParsedKeyList {
    keys: SecretKey[]
    error: string | null
}

/** One base64 value of exactly 32 bytes, canonical (it encodes back to the same text), or null. */
export function decodeKey(encoded: string): Buffer | null {
    const key = Buffer.from(encoded, 'base64')
    return key.length === KEY_BYTES && key.toString('base64') === encoded ? key : null
}

/**
 * The keys of a non-empty list value, or the first problem with the variable's name in it. An
 * empty value is the caller's decision (required, derived, optional), so it is not handled here.
 */
export function parseKeyList(name: string, value: string): ParsedKeyList {
    const keys: SecretKey[] = []
    for (const entry of value.split(',')) {
        const separator = entry.indexOf(':')
        const id = separator === -1 ? '' : entry.slice(0, separator).trim()
        const encoded = separator === -1 ? '' : entry.slice(separator + 1).trim()
        if (!KEY_ID_PATTERN.test(id)) {
            return {
                keys: [],
                error: `${name}: every entry is <keyId>:<base64>, keyId of [A-Za-z0-9_-], at most ${String(MAX_KEY_ID_LENGTH)} characters`,
            }
        }
        const key = decodeKey(encoded)
        if (key === null) {
            return {
                keys: [],
                error: `${name}: the key "${id}" must be ${String(KEY_BYTES)} bytes in base64`,
            }
        }
        if (keys.some((existing) => existing.id === id)) {
            return { keys: [], error: `${name}: the key id "${id}" is repeated` }
        }
        keys.push({ id, key })
    }
    return { keys, error: null }
}
