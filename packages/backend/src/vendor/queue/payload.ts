import { createHmac } from 'node:crypto'

import type { SecretBox } from '#vendor/utils/crypto/secret-box.js'
import { QueueJobError, type QueueJob } from './job.js'

// How a payload is stored. A plain job keeps its payload as JSON. A sensitive one keeps
// `{ v: 1, ct: base64(iv | tag | ciphertext) }`, sealed by the shared secret box with the job name
// as associated data (a ciphertext copied to a job of another type does not open), and the id of
// its key in its own column, which shows the rows still on an old key during a rotation.

export const SEALED_PAYLOAD_VERSION = 1

export interface StoredPayload {
    payload: unknown
    payloadKeyId: string | null
}

export interface SealedPayload {
    v: typeof SEALED_PAYLOAD_VERSION
    ct: string
}

const isSealedPayload = (value: unknown): value is SealedPayload =>
    typeof value === 'object' &&
    value !== null &&
    (value as { v?: unknown }).v === SEALED_PAYLOAD_VERSION &&
    typeof (value as { ct?: unknown }).ct === 'string'

export class QueuePayloadKeysMissingError extends Error {
    override readonly name = 'QueuePayloadKeysMissingError'

    constructor(job: string) {
        super(`Queue job "${job}" is sensitive and no QUEUE_PAYLOAD_KEYS are configured`)
    }
}

export function sealPayload<P>(
    job: QueueJob<P, unknown>,
    payload: P,
    box: SecretBox | null,
): StoredPayload {
    if (!job.sensitive) return { payload, payloadKeyId: null }
    if (box === null) throw new QueuePayloadKeysMissingError(job.name)
    const sealed = box.seal(Buffer.from(JSON.stringify(payload), 'utf8'), job.name)
    const stored: SealedPayload = {
        v: SEALED_PAYLOAD_VERSION,
        ct: sealed.ciphertext.toString('base64'),
    }
    return { payload: stored, payloadKeyId: sealed.keyId }
}

/**
 * The payload of a claimed row, opened and checked against the job's schema. A key id this process
 * does not hold throws `QueueJobError('key_unavailable')`; a payload that cannot be opened with its
 * key (another job's ciphertext, a tampered one) or that the schema refuses throws
 * `QueueJobError('invalid_payload')`. Neither message holds the payload.
 */
export function openPayload<P>(
    job: QueueJob<P, unknown>,
    stored: StoredPayload,
    box: SecretBox | null,
): P {
    let raw: unknown = stored.payload
    if (job.sensitive) {
        if (stored.payloadKeyId === null || !isSealedPayload(stored.payload)) {
            throw new QueueJobError('invalid_payload', 'the sealed payload cannot be opened')
        }
        // A key this process does not hold (no keys, or a rotation not deployed here yet) says
        // nothing about the payload: another process, or this one later, may open it.
        if (box?.hasKey(stored.payloadKeyId) !== true) {
            throw new QueueJobError(
                'key_unavailable',
                `the payload key "${stored.payloadKeyId}" is not configured in this process`,
            )
        }
        try {
            const plain = box.open(
                {
                    ciphertext: Buffer.from(stored.payload.ct, 'base64'),
                    keyId: stored.payloadKeyId,
                },
                job.name,
            )
            raw = JSON.parse(plain.toString('utf8')) as unknown
        } catch {
            throw new QueueJobError('invalid_payload', 'the sealed payload cannot be opened')
        }
    }
    const checked = job.validator.validate(raw)
    if (!checked.ok) {
        // The paths only: a message of the schema can quote the value.
        const paths = (checked.issues ?? [])
            .map((issue) => (issue.path === '' ? '(root)' : issue.path))
            .join(', ')
        throw new QueueJobError(
            'invalid_payload',
            job.sensitive ? 'the payload does not match the schema' : checked.messages.join('; '),
            { cause: paths === '' ? undefined : paths },
        )
    }
    return checked.value
}

/** The longest dedupe key stored (`jobs.dedupe_key varchar(200)`); an HMAC is 64 characters. */
export const MAX_DEDUPE_KEY_LENGTH = 200

/**
 * HMAC-SHA-256 (hex) of a dedupe key derived from personal data. The caller normalises the value
 * first (an email trimmed and lowercased, as `normalizeEmail` does): two spellings of one address
 * would otherwise give two keys and no dedupe.
 */
export function hmacDedupeKey(key: Buffer, value: string): string {
    return createHmac('sha256', key).update(value, 'utf8').digest('hex')
}

export interface PreparedJobRow extends StoredPayload {
    name: string
    sensitive: boolean
    maxAttempts: number
    timeoutMs: number
    dedupeKey: string | null
}

export class QueueDedupeKeyMissingError extends Error {
    override readonly name = 'QueueDedupeKeyMissingError'

    constructor(job: string) {
        super(`Queue job "${job}" hashes its dedupe key and QUEUE_DEDUPE_KEY is not configured`)
    }
}

/**
 * The values of a new row: the payload checked against the schema (a refused payload is a bug of
 * the caller and throws), sealed when the job is sensitive, the dedupe key hashed when the job says
 * so. The timeout and the attempts are copied to the row, so one claim can take jobs of types with
 * different timeouts.
 */
export function prepareJobRow<P>(
    job: QueueJob<P, unknown>,
    payload: P,
    options: {
        box: SecretBox | null
        dedupeHmacKey: Buffer | null
        dedupeKey?: string | undefined
    },
): PreparedJobRow {
    const checked = job.validator.validate(payload)
    if (!checked.ok) {
        throw new Error(
            `Queue job "${job.name}": the payload does not match its schema` +
                (job.sensitive ? '' : ` (${checked.messages.join('; ')})`),
        )
    }
    let dedupeKey: string | null = null
    if (options.dedupeKey !== undefined) {
        if (job.dedupeHmac) {
            if (options.dedupeHmacKey === null) throw new QueueDedupeKeyMissingError(job.name)
            dedupeKey = hmacDedupeKey(options.dedupeHmacKey, options.dedupeKey)
        } else {
            if (options.dedupeKey.length > MAX_DEDUPE_KEY_LENGTH) {
                throw new Error(
                    `Queue job "${job.name}": the dedupe key has ${String(options.dedupeKey.length)} characters, at most ${String(MAX_DEDUPE_KEY_LENGTH)}`,
                )
            }
            dedupeKey = options.dedupeKey
        }
    }
    return {
        name: job.name,
        sensitive: job.sensitive,
        maxAttempts: job.maxAttempts,
        timeoutMs: job.timeoutMs,
        dedupeKey,
        ...sealPayload(job, checked.value, options.box),
    }
}
