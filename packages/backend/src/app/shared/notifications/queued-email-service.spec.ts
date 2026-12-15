import { type } from '@arktype/type'
import { Result } from 'better-result'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { QueueJobContext } from '#vendor/queue/job.js'
import { QueueJobError } from '#vendor/queue/job.js'
import { uid } from '../../../test-support/ids.js'

// feat-449: the mail jobs of the queue. How the answer of emailService.send becomes the outcome
// of a job, the token link job that skips a stale token, the notice that is not enqueued while the
// mail is off. The database side is in queued-email.pg.test.ts.

const mocks = vi.hoisted(() => ({
    send: vi.fn(),
    isConfigured: vi.fn(() => true),
    configurationError: vi.fn((): string | null => null),
    enqueue: vi.fn(),
    lockById: vi.fn(),
    info: vi.fn(),
}))
vi.mock('./email-service.js', () => ({
    emailService: {
        send: mocks.send,
        isConfigured: mocks.isConfigured,
        configurationError: mocks.configurationError,
    },
}))
vi.mock('#app/queue/queue-service.js', () => ({ enqueue: mocks.enqueue }))
vi.mock('#app/shared/user/user-repository.js', () => ({
    userRepository: { lockById: mocks.lockById },
}))
vi.mock('#database/transaction.js', () => ({
    withTransaction: <T>(work: (tx: unknown) => Promise<T>): Promise<T> => work({ tx: true }),
}))
vi.mock('#vendor/utils/logger.js', () => ({
    default: { info: mocks.info, warn: vi.fn(), error: vi.fn() },
}))

const {
    sendQueuedEmail,
    defineTokenLinkEmailJob,
    enqueueEmailNotice,
    emailNoticeJob,
    issueTokenWithEmail,
} = await import('./queued-email-service.js')

const MAIL = { to: 'jane@example.com', subject: 'Hello', text: 'Hi', html: '<p>Hi</p>' }
const ctx = (): QueueJobContext<unknown> => ({
    id: '1',
    attempt: 1,
    maxAttempts: 5,
    signal: new AbortController().signal,
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    completeIn: () => Promise.resolve({ ok: true }),
    extend: () => Promise.resolve(true),
})

beforeEach(() => {
    vi.clearAllMocks()
    mocks.isConfigured.mockReturnValue(true)
    mocks.configurationError.mockReturnValue(null)
    mocks.enqueue.mockResolvedValue({ enqueued: true, id: 1n })
})

describe('sendQueuedEmail: the answer of emailService.send as the outcome of a job', () => {
    it('sent → done', async () => {
        mocks.send.mockResolvedValue(Result.ok({ messageId: 'm' }))
        await expect(sendQueuedEmail(MAIL)).resolves.toBeUndefined()
        expect(mocks.send).toHaveBeenCalledWith(MAIL)
    })

    it('a transport throw → retried, with the code only (no SMTP text, no address)', async () => {
        mocks.send.mockRejectedValue(new Error('550 mailbox jane@example.com unavailable'))
        const failure = await sendQueuedEmail(MAIL).catch((error: unknown) => error)
        expect(failure).toBeInstanceOf(QueueJobError)
        expect((failure as QueueJobError).code).toBe('transport_error')
        expect((failure as QueueJobError).message).toBe('transport_error')
        expect((failure as QueueJobError).cause).toBeUndefined()
    })

    it('a configuration error → dead at once with mail_not_configured', async () => {
        mocks.send.mockResolvedValue(
            Result.err({ _tag: 'Internal', publicMessage: 'Email service is disabled' }),
        )
        await expect(sendQueuedEmail(MAIL)).resolves.toEqual({
            outcome: 'fail',
            retry: false,
            code: 'mail_not_configured',
        })
    })

    it('a mail the service refuses → dead at once with invalid_message', async () => {
        mocks.send.mockResolvedValue(
            Result.err({ _tag: 'BadRequest', message: 'At least one recipient is required' }),
        )
        await expect(sendQueuedEmail(MAIL)).resolves.toEqual({
            outcome: 'fail',
            retry: false,
            code: 'invalid_message',
        })
    })
})

describe('defineTokenLinkEmailJob', () => {
    const isPendingById = vi.fn()
    const job = defineTokenLinkEmailJob({
        name: 'test.token-link',
        repository: { isPendingById },
        data: type({ name: 'string' }),
        render: (rawToken, data) => ({
            subject: `Hi ${data.name}`,
            text: `https://app.example.com/x?token=${rawToken}`,
            html: '<p>x</p>',
        }),
    })
    const payload = {
        tokenId: '31',
        rawToken: 'raw-secret',
        to: 'jane@example.com',
        data: { name: 'Jane' },
    }

    it('is sensitive: the raw token and the address are sealed at rest', () => {
        expect(job.sensitive).toBe(true)
    })

    it('a token still pending: renders and sends', async () => {
        isPendingById.mockResolvedValue(true)
        mocks.send.mockResolvedValue(Result.ok({ messageId: 'm' }))
        await expect(job.handle(payload, ctx())).resolves.toBeUndefined()
        expect(isPendingById).toHaveBeenCalledWith(31n)
        expect(mocks.send).toHaveBeenCalledWith({
            to: 'jane@example.com',
            subject: 'Hi Jane',
            text: 'https://app.example.com/x?token=raw-secret',
            html: '<p>x</p>',
        })
    })

    it('a token used, retired or expired: done with skipped_stale, no mail', async () => {
        isPendingById.mockResolvedValue(false)
        await expect(job.handle(payload, ctx())).resolves.toEqual({
            outcome: 'done',
            note: 'skipped_stale',
        })
        expect(mocks.send).not.toHaveBeenCalled()
    })
})

describe('issueTokenWithEmail', () => {
    const repository = {
        create: vi.fn(() => Promise.resolve({ id: 31n })),
        findByTokenHash: vi.fn(),
        invalidatePendingByUserId: vi.fn(() => Promise.resolve(0)),
        markUsed: vi.fn(),
        burn: vi.fn(),
        isPendingById: vi.fn(),
    }
    const job = defineTokenLinkEmailJob({
        name: 'test.issue-link',
        repository,
        data: type({}),
        render: () => ({ subject: 's', text: 't', html: 'h' }),
    })

    it('mail not configured: the configuration error, before the lock; nothing issued or enqueued', async () => {
        mocks.configurationError.mockReturnValue('Email service is disabled')
        const result = await issueTokenWithEmail(repository, job, {
            userId: uid(7),
            ttlMs: 60_000 as never,
            mail: () => ({ to: 'jane@example.com', data: {} }),
        })
        expect(Result.isError(result) && result.error).toMatchObject({
            _tag: 'Internal',
            publicMessage: 'Email service is disabled',
        })
        expect(mocks.lockById).not.toHaveBeenCalled()
        expect(repository.create).not.toHaveBeenCalled()
        expect(mocks.enqueue).not.toHaveBeenCalled()
    })

    it('enqueues the mail of the new token in the transaction of the token', async () => {
        mocks.lockById.mockResolvedValue({ id: 7n, email: 'jane@example.com' })
        const result = await issueTokenWithEmail(repository, job, {
            userId: uid(7),
            ttlMs: 60_000 as never,
            mail: (user) => ({ to: user.email ?? '', data: {} }),
        })
        expect(Result.isOk(result)).toBe(true)
        expect(mocks.enqueue).toHaveBeenCalledWith(
            job,
            expect.objectContaining({ tokenId: '31', to: 'jane@example.com', data: {} }),
            { tx: { tx: true } },
        )
    })
})

describe('enqueueEmailNotice', () => {
    it('is sensitive: the address, the IP and the browser are sealed at rest', () => {
        expect(emailNoticeJob.name).toBe('email.notice')
        expect(emailNoticeJob.sensitive).toBe(true)
    })

    it('enqueues the rendered mail with its dedupe key', async () => {
        await expect(enqueueEmailNotice(MAIL, { dedupeKey: 'k' })).resolves.toBe('enqueued')
        expect(mocks.enqueue).toHaveBeenCalledWith(emailNoticeJob, MAIL, { dedupeKey: 'k' })
    })

    it('a duplicate of an open notice is an answer, not an error', async () => {
        mocks.enqueue.mockResolvedValue({ enqueued: false })
        await expect(enqueueEmailNotice(MAIL)).resolves.toBe('duplicate')
    })

    it('mail off: nothing enqueued, one log line without the address', async () => {
        mocks.isConfigured.mockReturnValue(false)
        await expect(enqueueEmailNotice(MAIL, { userId: uid(7) })).resolves.toBe('mail_off')
        expect(mocks.enqueue).not.toHaveBeenCalled()
        expect(mocks.info).toHaveBeenCalledTimes(1)
        expect(JSON.stringify(mocks.info.mock.calls[0])).not.toContain('jane@example.com')
    })

    it('the job sends the mail and maps the answer like every mail job', async () => {
        mocks.send.mockResolvedValue(Result.err({ _tag: 'Internal', publicMessage: 'off' }))
        await expect(emailNoticeJob.handle(MAIL, ctx())).resolves.toEqual({
            outcome: 'fail',
            retry: false,
            code: 'mail_not_configured',
        })
    })
})
