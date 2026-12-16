import { type } from '@arktype/type'
import { describe, expect, it } from 'vitest'

import { createSecretBox } from '#vendor/utils/crypto/secret-box.js'

import { defineQueueJob, QueueJobError } from './job.js'
import {
    hmacDedupeKey,
    openPayload,
    prepareJobRow,
    QueueDedupeKeyMissingError,
    QueuePayloadKeysMissingError,
    sealPayload,
} from './payload.js'

const key = (id: string, byte: number) => ({ id, key: Buffer.alloc(32, byte) })
const handle = (): Promise<undefined> => Promise.resolve(undefined)
const schema = type({ to: 'string.email', token: 'string' })
const sensitive = defineQueueJob({ name: 'email.reset', payload: schema, handle, sensitive: true })
const other = defineQueueJob({ name: 'email.other', payload: schema, handle, sensitive: true })
const plain = defineQueueJob({ name: 'email.notice', payload: schema, handle })
const value = { to: 'a@example.com', token: 'raw-token' }

describe('payload sealing', () => {
    it('keeps a plain payload as it is', () => {
        expect(sealPayload(plain, value, null)).toEqual({ payload: value, payloadKeyId: null })
    })

    it('stores a sensitive payload as { v: 1, ct } with the key id, and opens it again', () => {
        const box = createSecretBox([key('k1', 1)])
        const stored = sealPayload(sensitive, value, box)
        expect(stored.payloadKeyId).toBe('k1')
        expect(stored.payload).toEqual({ v: 1, ct: expect.any(String) })
        expect(JSON.stringify(stored.payload)).not.toContain('raw-token')
        expect(openPayload(sensitive, stored, box)).toEqual(value)
    })

    it('refuses to seal without keys', () => {
        expect(() => sealPayload(sensitive, value, null)).toThrow(QueuePayloadKeysMissingError)
    })

    it('does not open a ciphertext under another job name (AAD)', () => {
        const box = createSecretBox([key('k1', 1)])
        const stored = sealPayload(sensitive, value, box)
        expect(() => openPayload(other, stored, box)).toThrow(QueueJobError)
        expect(() => openPayload(other, stored, box)).toThrow(/cannot be opened/)
    })

    it('rotation: a payload sealed with k1 opens under k2,k1; new payloads go to k2', () => {
        const before = createSecretBox([key('k1', 1)])
        const old = sealPayload(sensitive, value, before)
        const after = createSecretBox([key('k2', 2), key('k1', 1)])
        expect(openPayload(sensitive, old, after)).toEqual(value)
        expect(sealPayload(sensitive, value, after).payloadKeyId).toBe('k2')
        // A key this process does not hold: key_unavailable (retryable), not invalid_payload.
        expect(() => openPayload(sensitive, old, createSecretBox([key('k2', 2)]))).toThrow(
            expect.objectContaining({ code: 'key_unavailable' }),
        )
        expect(() => openPayload(sensitive, old, null)).toThrow(
            expect.objectContaining({ code: 'key_unavailable' }),
        )
        // The same key id holding another key: the tag fails, invalid_payload.
        expect(() => openPayload(sensitive, old, createSecretBox([key('k1', 9)]))).toThrow(
            expect.objectContaining({ code: 'invalid_payload' }),
        )
    })

    it('checks the payload against the schema before the handler, without quoting a sensitive one', () => {
        const box = createSecretBox([key('k1', 1)])
        const bad = sealPayload(sensitive, { to: 'not-an-email', token: 't' }, box)
        let error: unknown
        try {
            openPayload(sensitive, bad, box)
        } catch (caught: unknown) {
            error = caught
        }
        expect(error).toBeInstanceOf(QueueJobError)
        expect((error as QueueJobError).code).toBe('invalid_payload')
        expect((error as Error).message).not.toContain('not-an-email')
        expect(() => openPayload(plain, { payload: { to: 1 }, payloadKeyId: null }, null)).toThrow(
            QueueJobError,
        )
    })
})

describe('prepareJobRow', () => {
    it('refuses a payload outside the schema (a bug of the caller)', () => {
        expect(() =>
            prepareJobRow(plain, { to: 'x' } as never, { box: null, dedupeHmacKey: null }),
        ).toThrow(/does not match its schema/)
    })

    it('copies the timeout and the attempts of the type to the row', () => {
        const job = defineQueueJob({
            name: 'a.b',
            payload: schema,
            handle,
            timeout: '30s',
            maxAttempts: 3,
        })
        expect(prepareJobRow(job, value, { box: null, dedupeHmacKey: null })).toEqual({
            name: 'a.b',
            sensitive: false,
            maxAttempts: 3,
            timeoutMs: 30_000,
            dedupeKey: null,
            payload: value,
            payloadKeyId: null,
        })
    })

    it('refuses a plain dedupe key over 200 characters before any SQL', () => {
        expect(() =>
            prepareJobRow(plain, value, {
                box: null,
                dedupeHmacKey: null,
                dedupeKey: 'k'.repeat(201),
            }),
        ).toThrow(/dedupe key has 201 characters, at most 200/)
        expect(
            prepareJobRow(plain, value, {
                box: null,
                dedupeHmacKey: null,
                dedupeKey: 'k'.repeat(200),
            }).dedupeKey,
        ).toHaveLength(200)
        const hashing = defineQueueJob({
            name: 'a.long',
            payload: schema,
            handle,
            dedupeHmac: true,
        })
        expect(
            prepareJobRow(hashing, value, {
                box: null,
                dedupeHmacKey: Buffer.alloc(32, 4),
                dedupeKey: 'x'.repeat(500),
            }).dedupeKey,
        ).toHaveLength(64)
    })

    it('stores a plain dedupe key as given, a personal one as its HMAC', () => {
        const hmacKey = Buffer.alloc(32, 4)
        expect(
            prepareJobRow(plain, value, { box: null, dedupeHmacKey: null, dedupeKey: 'k-1' })
                .dedupeKey,
        ).toBe('k-1')
        const hashing = defineQueueJob({
            name: 'a.hash',
            payload: schema,
            handle,
            dedupeHmac: true,
        })
        const row = prepareJobRow(hashing, value, {
            box: null,
            dedupeHmacKey: hmacKey,
            dedupeKey: 'a@example.com',
        })
        expect(row.dedupeKey).toBe(hmacDedupeKey(hmacKey, 'a@example.com'))
        expect(row.dedupeKey).toMatch(/^[0-9a-f]{64}$/)
        expect(() =>
            prepareJobRow(hashing, value, { box: null, dedupeHmacKey: null, dedupeKey: 'x' }),
        ).toThrow(QueueDedupeKeyMissingError)
    })
})
