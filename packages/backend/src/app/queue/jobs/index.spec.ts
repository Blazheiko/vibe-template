import { describe, expect, it, vi } from 'vitest'

import { moduleInstalled } from '../../../test-support/modules.js'

vi.mock('#logger', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

// feat-449: the registry of queue job types. The base registers the mails of the application;
// the `oauth` module adds its link mail at the `queue-jobs` slot, and a project without the module
// (profile `base`) does not register it.

const { queueJobs } = await import('./index.js')
const names = queueJobs.map((job) => job.name)

describe('queue job registry', () => {
    it('registers the mails of the base, each name once', () => {
        expect(names).toEqual(
            expect.arrayContaining([
                'auth.password-reset-request',
                'email.password-reset',
                'email.verify-registration',
                'email.verify-link',
                'email.notice',
            ]),
        )
        expect(new Set(names).size).toBe(names.length)
    })

    it('the token mails and the reset request are sensitive; the notice is not', () => {
        const sensitive = Object.fromEntries(queueJobs.map((job) => [job.name, job.sensitive]))
        expect(sensitive).toMatchObject({
            'auth.password-reset-request': true,
            'email.password-reset': true,
            'email.verify-registration': true,
            'email.verify-link': true,
            'email.notice': false,
        })
    })

    it('so the queue keys are required in every environment, not only production-like', async () => {
        const { getQueueKeysError } = await import('../queue-config-check.js')
        const error = getQueueKeysError({ payloadKeys: [], dedupeKey: null }, queueJobs, false)
        expect(error).toMatch(/QUEUE_PAYLOAD_KEYS is required: the queue job ".+" is sensitive/)
        expect(error).toMatch(/QUEUE_DEDUPE_KEY is required: the queue job ".+" hashes/)
    })

    it('oauth.verify-link is registered exactly when the oauth module is installed', () => {
        expect(names.includes('oauth.verify-link')).toBe(moduleInstalled('oauth'))
    })
})
