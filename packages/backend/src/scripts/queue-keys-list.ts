import { randomBytes } from 'node:crypto'

import { decodeKey, KEY_BYTES, parseKeyList } from '../vendor/utils/crypto/key-list.js'
import { nextKeyId, type PlannedKeys } from './mfa-keys-list.js'

// The values of the queue keys. QUEUE_PAYLOAD_KEYS is a key list in the format of
// MFA_ENCRYPTION_KEYS (the first key seals, every key opens; a rotation puts a new key first and
// keeps the old ones). QUEUE_DEDUPE_KEY is one base64 key of 32 bytes for the HMAC of personal
// dedupe keys; it is not rotated (a new key no longer matches the open jobs' keys).

type Random = (size: number) => Buffer

export const PAYLOAD_KEYS = 'QUEUE_PAYLOAD_KEYS'
export const DEDUPE_KEY = 'QUEUE_DEDUPE_KEY'

export type CheckedValue = { ok: true; note: string } | { ok: false; error: string }

/** QUEUE_PAYLOAD_KEYS checked with the server's parser; empty is an error here. */
export function checkQueuePayloadKeys(value: string): CheckedValue {
    if (value.trim() === '') return { ok: false, error: `${PAYLOAD_KEYS} is not set` }
    const parsed = parseKeyList(PAYLOAD_KEYS, value.trim())
    if (parsed.error !== null) return { ok: false, error: parsed.error }
    const [writer, ...readers] = parsed.keys.map((key) => key.id)
    return {
        ok: true,
        note:
            `${String(parsed.keys.length)} key(s); new payloads sealed with "${String(writer)}"` +
            (readers.length > 0 ? `, also read: ${readers.join(', ')}` : ''),
    }
}

export function checkQueueDedupeKey(value: string): CheckedValue {
    if (value.trim() === '') return { ok: false, error: `${DEDUPE_KEY} is not set` }
    return decodeKey(value.trim()) === null
        ? { ok: false, error: `${DEDUPE_KEY} must be ${String(KEY_BYTES)} bytes in base64` }
        : { ok: true, note: 'valid' }
}

export const newQueuePayloadKeys = (random: Random = randomBytes): string =>
    `k1:${random(KEY_BYTES).toString('base64')}`

export const newQueueDedupeKey = (random: Random = randomBytes): string =>
    random(KEY_BYTES).toString('base64')

/** The current list with a new key first; refuses an empty or invalid list. */
export function rotateQueuePayloadKeys(current: string, random: Random = randomBytes): PlannedKeys {
    if (current.trim() === '') {
        return { ok: false, error: `${PAYLOAD_KEYS} is empty: there is nothing to rotate` }
    }
    const parsed = parseKeyList(PAYLOAD_KEYS, current.trim())
    if (parsed.error !== null) return { ok: false, error: parsed.error }
    const id = nextKeyId(parsed.keys.map((key) => key.id))
    const kept = current
        .split(',')
        .map((entry) => entry.trim())
        .join(',')
    return {
        ok: true,
        value: `${id}:${random(KEY_BYTES).toString('base64')},${kept}`,
        note: `New key "${id}" seals from now on; every key before it still opens.`,
    }
}
