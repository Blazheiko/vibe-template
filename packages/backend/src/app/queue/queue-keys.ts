import queueConfig from '#config/queue.js'
import { createSecretBox, type SecretBox } from '#vendor/utils/crypto/secret-box.js'

// The keys of the queue, built once from the config: the secret box of the sensitive payloads
// (QUEUE_PAYLOAD_KEYS, the first key seals) and the HMAC key of personal dedupe keys
// (QUEUE_DEDUPE_KEY). Null when the variable is not set; validateRuntimeConfig refuses a start
// without them where a registered job needs them.

let box: SecretBox | null | undefined

export function queueSecretBox(): SecretBox | null {
    box ??= queueConfig.payloadKeys.length > 0 ? createSecretBox(queueConfig.payloadKeys) : null
    return box
}

export function queueDedupeHmacKey(): Buffer | null {
    return queueConfig.dedupeKey
}
