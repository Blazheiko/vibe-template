import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

// AES-256-GCM for secrets at rest (the TOTP secrets, the payloads of sensitive queue jobs). The
// associated data binds a ciphertext to its owner, so a row copied to another owner does not
// decrypt there. The first key writes; every key of the list reads, by the id stored with
// the ciphertext, which lets the keys rotate without re-encrypting everything at once.

const IV_BYTES = 12
const TAG_BYTES = 16

/** One key of a key list (`<id>:<base64 of 32 bytes>`, see key-list.ts). */
export interface SecretKey {
    /** Stored next to every ciphertext, so a rotated key still reads what it wrote. */
    id: string
    key: Buffer
}

export interface SealedSecret {
    /** iv (12) | tag (16) | ciphertext */
    ciphertext: Buffer
    keyId: string
}

export class SecretBoxError extends Error {
    constructor(message: string) {
        super(message)
        this.name = 'SecretBoxError'
    }
}

export interface SecretBox {
    seal(plaintext: Buffer, associatedData: string): SealedSecret
    /** Throws SecretBoxError for an unknown key, a wrong owner or a tampered ciphertext. */
    open(sealed: SealedSecret, associatedData: string): Buffer
    /** Whether a key of this id is in the list (it may open what that key sealed). */
    hasKey(keyId: string): boolean
}

export function createSecretBox(keys: readonly SecretKey[]): SecretBox {
    const writer = keys[0]
    if (writer === undefined) throw new SecretBoxError('secret box: no key')
    const byId = new Map(keys.map((entry) => [entry.id, entry.key]))

    return {
        hasKey(keyId): boolean {
            return byId.has(keyId)
        },
        seal(plaintext, associatedData): SealedSecret {
            const iv = randomBytes(IV_BYTES)
            const cipher = createCipheriv('aes-256-gcm', writer.key, iv, {
                authTagLength: TAG_BYTES,
            })
            cipher.setAAD(Buffer.from(associatedData, 'utf8'))
            const body = Buffer.concat([cipher.update(plaintext), cipher.final()])
            return {
                ciphertext: Buffer.concat([iv, cipher.getAuthTag(), body]),
                keyId: writer.id,
            }
        },
        open(sealed, associatedData): Buffer {
            const key = byId.get(sealed.keyId)
            if (key === undefined) {
                throw new SecretBoxError(`secret box: unknown key "${sealed.keyId}"`)
            }
            if (sealed.ciphertext.length < IV_BYTES + TAG_BYTES) {
                throw new SecretBoxError('secret box: ciphertext too short')
            }
            const iv = sealed.ciphertext.subarray(0, IV_BYTES)
            const tag = sealed.ciphertext.subarray(IV_BYTES, IV_BYTES + TAG_BYTES)
            const body = sealed.ciphertext.subarray(IV_BYTES + TAG_BYTES)
            const decipher = createDecipheriv('aes-256-gcm', key, iv, {
                authTagLength: TAG_BYTES,
            })
            decipher.setAAD(Buffer.from(associatedData, 'utf8'))
            decipher.setAuthTag(tag)
            try {
                return Buffer.concat([decipher.update(body), decipher.final()])
            } catch {
                throw new SecretBoxError('secret box: the ciphertext does not open with this key')
            }
        },
    }
}
