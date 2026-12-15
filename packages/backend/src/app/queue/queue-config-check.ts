import type { QueueConfig } from '#config/queue.js'

// When the queue keys are required. A process without a worker still seals payloads and hashes
// dedupe keys in enqueue, so the rule does not depend on QUEUE_ENABLED.

/** What a registered job type needs of the keys. */
export interface QueueJobKeyNeeds {
    name: string
    sensitive: boolean
    dedupeHmac: boolean
}

/** How to get the keys, appended to every refusal. */
export const QUEUE_KEYS_FIX =
    'generate them with `make queue-keys ARGS=--write` (pnpm --filter backend queue:keys --write)'

/**
 * QUEUE_PAYLOAD_KEYS (at least one key) and QUEUE_DEDUPE_KEY: always in a production-like
 * environment, elsewhere as soon as a registered job type is sensitive or hashes its dedupe key.
 * The format of a value that is set is checked by the config itself (configError).
 */
export function getQueueKeysError(
    config: Pick<QueueConfig, 'payloadKeys' | 'dedupeKey'>,
    jobs: readonly QueueJobKeyNeeds[],
    isProductionLike: boolean,
): string | null {
    const sensitive = jobs.find((job) => job.sensitive)
    const hashing = jobs.find((job) => job.dedupeHmac)
    const problems: string[] = []
    if (config.payloadKeys.length === 0) {
        if (isProductionLike) {
            problems.push('QUEUE_PAYLOAD_KEYS is required in a production-like environment')
        } else if (sensitive !== undefined) {
            problems.push(
                `QUEUE_PAYLOAD_KEYS is required: the queue job "${sensitive.name}" is sensitive`,
            )
        }
    }
    if (config.dedupeKey === null) {
        if (isProductionLike) {
            problems.push('QUEUE_DEDUPE_KEY is required in a production-like environment')
        } else if (hashing !== undefined) {
            problems.push(
                `QUEUE_DEDUPE_KEY is required: the queue job "${hashing.name}" hashes its dedupe key`,
            )
        }
    }
    return problems.length > 0 ? `${problems.join('; ')}; ${QUEUE_KEYS_FIX}` : null
}
