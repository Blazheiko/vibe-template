import { type } from '@arktype/type'
import { describe, expect, it } from 'vitest'

import { assertUniqueQueueJobNames, defineQueueJob, isQueueJobName } from './job.js'

const payload = type({ to: 'string' })
const handle = (): Promise<undefined> => Promise.resolve(undefined)

describe('defineQueueJob', () => {
    it('fills the defaults: 5 attempts, a 1 minute timeout, 5s…10m backoff, plain', () => {
        const job = defineQueueJob({ name: 'email.notice', payload, handle })
        expect(job).toMatchObject({
            name: 'email.notice',
            maxAttempts: 5,
            timeoutMs: 60_000,
            sensitive: false,
            dedupeHmac: false,
            backoff: { baseMs: 5_000, maxMs: 600_000 },
        })
        expect(Object.isFrozen(job)).toBe(true)
    })

    it('validates its payload with the schema', () => {
        const job = defineQueueJob({ name: 'email.notice', payload, handle })
        expect(job.validator.validate({ to: 'a@b.c' })).toEqual({
            ok: true,
            value: { to: 'a@b.c' },
        })
        expect(job.validator.validate({ to: 1 }).ok).toBe(false)
    })

    it.each(['Email.notice', 'email..notice', 'email_notice', '.email', 'email.', 'a'.repeat(101)])(
        'refuses the name %s',
        (name) => {
            expect(() => defineQueueJob({ name, payload, handle })).toThrow(/Queue job name/)
        },
    )

    it('takes dotted kebab-case names', () => {
        expect(isQueueJobName('auth.password-reset-request')).toBe(true)
        expect(isQueueJobName('oauth.verify-link')).toBe(true)
    })

    it.each([0, 101, 1.5])('refuses maxAttempts %s', (maxAttempts) => {
        expect(() => defineQueueJob({ name: 'a.b', payload, handle, maxAttempts })).toThrow(
            /maxAttempts/,
        )
    })

    it('refuses a bad timeout or backoff', () => {
        expect(() => defineQueueJob({ name: 'a.b', payload, handle, timeout: '5' })).toThrow(
            /timeout/,
        )
        expect(() => defineQueueJob({ name: 'a.b', payload, handle, timeout: '2h' })).toThrow(
            /at most 1h/,
        )
        expect(() =>
            defineQueueJob({ name: 'a.b', payload, handle, backoff: { base: '1m', max: '1s' } }),
        ).toThrow(/backoff.max/)
    })
})

describe('assertUniqueQueueJobNames', () => {
    it('refuses two jobs of one name', () => {
        const job = defineQueueJob({ name: 'a.b', payload, handle })
        expect(() => {
            assertUniqueQueueJobNames([job, job])
        }).toThrow('Duplicate queue job name "a.b"')
        expect(() => {
            assertUniqueQueueJobNames([job])
        }).not.toThrow()
    })
})
