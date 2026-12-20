import { env } from 'node:process'

import { createEnvReader } from '#vendor/utils/env/env-reader.js'
import { declareEnv } from '#vendor/utils/env/env-semantics.js'
import { DB_POOL_MAX } from '#config/database-pool.js'
import { decodeKey, parseKeyList } from '#vendor/utils/crypto/key-list.js'
import type { SecretKey } from '#vendor/utils/crypto/secret-box.js'

// The background job queue (app/queue, documentation/backend/queue.md). Whether a key is
// required depends on the registry and the environment: validateRuntimeConfig decides it
// (getQueueKeysError in app/queue/queue-config-check.ts).

// The empty-value semantics of each variable (vendor/utils/env/env-semantics.ts). The keys are
// `error`: an empty key is refused by getQueueKeysError wherever a registered job needs it, which
// in this template is everywhere (the mail jobs are sensitive); `make env` fills both.
export const QUEUE_ENV_SPEC = declareEnv({
    QUEUE_ENABLED: 'default',
    QUEUE_CONCURRENCY: 'default',
    QUEUE_POLL_MS: 'default',
    QUEUE_PAYLOAD_KEYS: 'error',
    QUEUE_DEDUPE_KEY: 'error',
    QUEUE_DONE_RETENTION_DAYS: 'default',
    QUEUE_DEAD_RETENTION_DAYS: 'default',
    QUEUE_PURGE_BATCH_SIZE: 'default',
})

export interface QueueConfig {
    /** QUEUE_ENABLED: whether this process runs the worker (default true); enqueue always writes. */
    enabled: boolean
    /** QUEUE_CONCURRENCY: jobs this process runs at once (default 4, 1…QUEUE_CONCURRENCY_MAX). */
    concurrency: number
    /** QUEUE_POLL_MS: the wait between passes that found no due job (default 1000, 100…60000). */
    pollMs: number
    /** QUEUE_PAYLOAD_KEYS: `<keyId>:<base64>[,…]`, the first encrypts; empty when not set. */
    payloadKeys: readonly SecretKey[]
    /** QUEUE_DEDUPE_KEY: base64 of 32 bytes, the HMAC key of personal dedupe keys; never rotated. */
    dedupeKey: Buffer | null
    /** QUEUE_DONE_RETENTION_DAYS: how long a done job is kept (default 7). */
    doneRetentionDays: number
    /** QUEUE_DEAD_RETENTION_DAYS: how long a dead job is kept (default 30). */
    deadRetentionDays: number
    /** QUEUE_PURGE_BATCH_SIZE: rows one DELETE of the retention job removes (default 1000). */
    purgeBatchSize: number
    configError: string | null
}

/**
 * A running job holds a connection of the main pool while it writes (its transaction, its result):
 * at most half the pool, so HTTP requests always keep the other half.
 */
export const QUEUE_CONCURRENCY_MAX = Math.floor(DB_POOL_MAX / 2)

export function readQueueConfig(source: NodeJS.ProcessEnv = env): QueueConfig {
    const reader = createEnvReader(source, QUEUE_ENV_SPEC)
    const errors: string[] = []

    const enabled = reader.bool('QUEUE_ENABLED', true)
    const concurrency = reader.int('QUEUE_CONCURRENCY', 4, { min: 1, max: QUEUE_CONCURRENCY_MAX })
    const pollMs = reader.int('QUEUE_POLL_MS', 1000, { min: 100, max: 60_000 })
    const doneRetentionDays = reader.int('QUEUE_DONE_RETENTION_DAYS', 7, { min: 1, max: 3650 })
    const deadRetentionDays = reader.int('QUEUE_DEAD_RETENTION_DAYS', 30, { min: 1, max: 3650 })
    const purgeBatchSize = reader.int('QUEUE_PURGE_BATCH_SIZE', 1000, { min: 1, max: 10_000 })

    let payloadKeys: SecretKey[] = []
    // Blank reads as missing here; getQueueKeysError, which knows the jobs, refuses it.
    const rawKeys = source['QUEUE_PAYLOAD_KEYS']?.trim() ?? ''
    if (rawKeys !== '') {
        const parsed = parseKeyList('QUEUE_PAYLOAD_KEYS', rawKeys)
        if (parsed.error !== null) errors.push(parsed.error)
        payloadKeys = parsed.keys
    }

    let dedupeKey: Buffer | null = null
    const rawDedupe = source['QUEUE_DEDUPE_KEY']?.trim() ?? ''
    if (rawDedupe !== '') {
        dedupeKey = decodeKey(rawDedupe)
        if (dedupeKey === null) errors.push('QUEUE_DEDUPE_KEY must be 32 bytes in base64')
    }

    if (reader.error !== null) errors.unshift(reader.error)
    return {
        enabled,
        concurrency,
        pollMs,
        payloadKeys,
        dedupeKey,
        doneRetentionDays,
        deadRetentionDays,
        purgeBatchSize,
        configError: errors.length > 0 ? errors.join('; ') : null,
    }
}

export default Object.freeze(readQueueConfig())
