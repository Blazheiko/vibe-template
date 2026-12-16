import { Result } from 'better-result'
import { ms } from 'shared/brand'
import { and, eq, isNull } from 'drizzle-orm'
import { afterAll, beforeEach, expect, it, vi } from 'vitest'

import { hasPg } from '../../../test-support/pg-test-db.js'
import { describeIf } from '../../../test-support/describe-if.js'
import { createFactories } from '../../../test-support/factories/index.js'
import type { UserId } from '#app/shared/domain/ids.js'

// feat-449: the mails through the job queue, on a real PostgreSQL with the real registry and the
// PG store. The token and its mail job commit together; the public "forgot password" enqueues
// the same request for any address; the worker issues the token, enqueues the mail and finishes
// the request in one transaction; a stale token is not mailed; the answers of the transport.
// The SMTP transport is a spy on emailService; everything else is the application's.

const logged = vi.hoisted(() => {
    const lines: unknown[] = []
    const record =
        (level: string) =>
        (...args: unknown[]): void => {
            lines.push([level, ...args])
        }
    const logger = {
        error: record('error'),
        warn: record('warn'),
        info: record('info'),
        debug: record('debug'),
        child: (): unknown => logger,
    }
    process.env['QUEUE_PAYLOAD_KEYS'] = `k1:${Buffer.alloc(32, 4).toString('base64')}`
    process.env['QUEUE_DEDUPE_KEY'] = Buffer.alloc(32, 5).toString('base64')
    process.env['FRONTEND_URL'] = 'https://app.example.com'
    return { lines, logger }
})
vi.mock('#logger', () => ({ default: logged.logger }))
vi.mock('#vendor/utils/logger.js', () => ({ default: logged.logger }))
vi.mock('#app/shared/auth/auth-throttle-service.js', () => ({
    consumeAuthThrottle: () => Promise.resolve({ allowed: true, count: 1 }),
    resetAuthThrottle: () => Promise.resolve(undefined),
}))
// The sessions live in Redis: none here (a reset ends nothing, a sign-in has no familiar device).
vi.mock('#vendor/utils/session/redis-session-storage.js', () => ({
    destroyAllSessions: () => Promise.resolve({ deleted: 0, complete: true }),
    listSessions: () => Promise.resolve({ sessions: [], next: null }),
}))
vi.mock('#app/features/notifications/user-notification-service.js', () => ({
    userNotificationService: { security: vi.fn(), supportReply: vi.fn() },
}))

describeIf(hasPg)('mails through the queue on PostgreSQL', async () => {
    const { db, pool } = await import('#database/db.js')
    const factories = createFactories(import.meta.url)
    const { passwordResetTokens, emailLinkVerifications } = await import('#database/schema.js')
    const { emailService } = await import('#app/shared/notifications/email-service.js')
    const { userRepository } = await import('#app/shared/user/user-repository.js')
    const { passwordResetRepository } =
        await import('#app/shared/auth/password-reset-repository.js')
    const { issueTokenLocked } = await import('#app/shared/auth/one-time-token.js')
    const { conflict } = await import('#app/shared/errors/errors.js')
    const { passwordResetService, passwordResetEmailJob } =
        await import('#app/features/auth/password-reset-service.js')
    const { emailVerificationService } =
        await import('#app/features/auth/email-verification-service.js')
    const { announceMfaChange } = await import('#app/features/mfa/mfa-notice-service.js')
    const { enqueue, retryDeadJob } = await import('#app/queue/queue-service.js')
    const { pgQueueStore } = await import('#app/queue/queue-repository.js')
    const { queueSecretBox } = await import('#app/queue/queue-keys.js')
    const { queueJobs } = await import('#app/queue/jobs/index.js')
    const { createQueueWorker } = await import('#vendor/queue/worker.js')
    const { QueueJobRowId } = await import('#app/shared/domain/ids.js')

    type Store = typeof pgQueueStore
    const workerFor = (store: Store = pgQueueStore, concurrency = 1) =>
        createQueueWorker({
            store,
            jobs: queueJobs,
            concurrency,
            pollMs: 50,
            secretBox: queueSecretBox(),
            logger: logged.logger,
            reporter: { captureException: vi.fn() },
            random: () => 0.5,
        })

    const sent: { to: string; text: string; html: string }[] = []
    const send = vi.spyOn(emailService, 'send')
    const configured = vi.spyOn(emailService, 'isConfigured')
    const configurationError = vi.spyOn(emailService, 'configurationError')
    const transportOk = (): void => {
        send.mockImplementation((input) => {
            sent.push({
                to: typeof input.to === 'string' ? input.to : JSON.stringify(input.to),
                text: input.text ?? '',
                html: input.html ?? '',
            })
            return Promise.resolve(
                Result.ok({ messageId: 'm', accepted: [], rejected: [], response: '250' }),
            )
        })
    }
    const mailOff = (): void => {
        configured.mockReturnValue(false)
        configurationError.mockReturnValue('Email service is disabled')
    }

    interface JobRow {
        id: string
        name: string
        status: string
        attempts: number
        last_error: string | null
        payload: unknown
        dedupe_key: string | null
    }
    const jobs = async (name?: string): Promise<JobRow[]> => {
        const { rows } = await pool.query<JobRow>(
            `SELECT id::text, name, status, attempts, last_error, payload, dedupe_key FROM jobs
             ${name === undefined ? '' : 'WHERE name = $1'} ORDER BY id`,
            name === undefined ? [] : [name],
        )
        return rows
    }
    const makeAllDue = async (): Promise<void> => {
        await pool.query(
            `UPDATE jobs SET run_at = (clock_timestamp() AT TIME ZONE 'UTC') - interval '1 second'
             WHERE status = 'pending'`,
        )
    }
    /** Makes only the pending jobs of one name due: the others keep their `run_at`. */
    const makeDue = async (name: string): Promise<void> => {
        await pool.query(
            `UPDATE jobs SET run_at = (clock_timestamp() AT TIME ZONE 'UTC') - interval '1 second'
             WHERE status = 'pending' AND name = $1`,
            [name],
        )
    }
    const postpone = async (name: string): Promise<void> => {
        await pool.query(
            `UPDATE jobs SET run_at = (clock_timestamp() AT TIME ZONE 'UTC') + interval '1 hour'
             WHERE name = $1 AND status = 'pending'`,
            [name],
        )
    }
    /** Runs the worker until a pass claims nothing (retries made due at once). */
    const drain = async (store: Store = pgQueueStore): Promise<string[]> => {
        const worker = workerFor(store)
        const results: string[] = []
        for (let pass = 0; pass < 30; pass += 1) {
            await makeAllDue()
            const summary = await worker.runOnce()
            if (summary.claimed === 0 && summary.reaped === 0) break
            results.push(...summary.results)
        }
        return results
    }
    const pendingResetTokens = async (userId: UserId) =>
        db
            .select({ id: passwordResetTokens.id, tokenHash: passwordResetTokens.tokenHash })
            .from(passwordResetTokens)
            .where(and(eq(passwordResetTokens.userId, userId), isNull(passwordResetTokens.usedAt)))
    const allResetTokens = async (userId: UserId) =>
        db
            .select({ id: passwordResetTokens.id })
            .from(passwordResetTokens)
            .where(eq(passwordResetTokens.userId, userId))
    const tokenOf = (mail: { text: string }): string => {
        const match = /token=([\w%-]+)/.exec(mail.text)
        if (match?.[1] === undefined) throw new Error('no link in the mail')
        return decodeURIComponent(match[1])
    }

    /**
     * "Forgot password" for the user, then one worker pass over the request alone: the token is
     * issued and its mail job is pending (the next pass sends it).
     */
    const issueReset = async (user: { email: string | null }): Promise<void> => {
        await passwordResetService.requestPasswordReset(user.email ?? '', {
            ipAddress: '1.1.1.1',
        })
        await makeAllDue()
        const pass = await workerFor().runOnce()
        expect(pass.results).toEqual(['done'])
    }

    beforeEach(async () => {
        await pool.query('DELETE FROM jobs')
        sent.length = 0
        logged.lines.length = 0
        send.mockReset()
        configured.mockReset()
        configurationError.mockReset()
        configured.mockReturnValue(true)
        configurationError.mockReturnValue(null)
        transportOk()
    })
    afterAll(async () => {
        await pool.query('DELETE FROM jobs')
        send.mockRestore()
        configured.mockRestore()
        configurationError.mockRestore()
        await pool.end()
    })

    // --- one transaction for the token and its job --------------------------------------------

    it.each([
        ['returns Result.err', () => Promise.resolve(Result.err(conflict('claim_lost')))],
        ['throws', () => Promise.reject(new Error('enqueue failed'))],
    ])('afterIssue %s: the earlier token stays valid, no new token, no job', async (_, fail) => {
        const user = await factories.makeUser(db)
        await issueReset(user)
        const before = await pendingResetTokens(user.id)
        expect(before).toHaveLength(1)
        const jobsBefore = await jobs()

        const attempt = issueTokenLocked(passwordResetRepository, {
            userId: user.id,
            ttlMs: ms(60_000),
            extra: { targetEmail: user.email },
            afterIssue: async (tx, issued) => {
                // A job written in the transaction, then the failure.
                await enqueue(
                    passwordResetEmailJob,
                    {
                        tokenId: String(issued.token.id),
                        rawToken: issued.rawToken,
                        to: user.email ?? '',
                        data: { name: '' },
                    },
                    { tx },
                )
                return await fail()
            },
        })
        const outcome = await attempt.then(
            (result) => (Result.isError(result) ? 'err' : 'ok'),
            () => 'threw',
        )
        expect(outcome).not.toBe('ok')

        expect(await pendingResetTokens(user.id)).toEqual(before)
        expect(await allResetTokens(user.id)).toHaveLength(1)
        expect(await jobs()).toEqual(jobsBefore)
    })

    // --- forgot password ----------------------------------------------------------------------

    it('forgotPassword: one request job for an existing and a missing address, no lookup and no lock in the request; the worker mails the existing one', async () => {
        const user = await factories.makeUser(db)
        const missing = factories.nextEmail()
        const findByEmail = vi.spyOn(userRepository, 'findByEmail')
        const lockById = vi.spyOn(userRepository, 'lockById')

        const known = await passwordResetService.requestPasswordReset(user.email ?? '', {
            ipAddress: '127.0.0.1',
        })
        const unknown = await passwordResetService.requestPasswordReset(missing, {
            ipAddress: '127.0.0.1',
        })
        expect(known).toEqual(unknown)
        expect(findByEmail).not.toHaveBeenCalled()
        expect(lockById).not.toHaveBeenCalled()
        const requests = await jobs('auth.password-reset-request')
        expect(requests).toHaveLength(2)
        // Sealed at rest, the dedupe key an HMAC: no address in the row.
        for (const row of requests) {
            expect(JSON.stringify(row)).not.toContain(user.email)
            expect(JSON.stringify(row)).not.toContain(missing)
            expect(row.dedupe_key).toMatch(/^[0-9a-f]{64}$/)
        }
        findByEmail.mockRestore()
        lockById.mockRestore()

        // A new worker, as after a restart.
        await drain()
        expect(sent.map((mail) => mail.to)).toEqual([user.email])
        expect((await jobs('auth.password-reset-request')).map((row) => row.status)).toEqual([
            'done',
            'done',
        ])
        const tokens = await pendingResetTokens(user.id)
        expect(tokens).toHaveLength(1)
        const { hashToken } = await import('#app/shared/auth/one-time-token.js')
        expect(tokens[0]?.tokenHash).toBe(hashToken(tokenOf(sent[0]!) as never))
        // The missing address ended no_account, logged as a note, without the address.
        expect(JSON.stringify(logged.lines)).toContain('no_account')
    })

    it('two requests for one address while the first is pending: one job', async () => {
        const user = await factories.makeUser(db)
        await passwordResetService.requestPasswordReset(user.email ?? '', { ipAddress: '1.1.1.1' })
        await passwordResetService.requestPasswordReset(` ${(user.email ?? '').toUpperCase()} `, {
            ipAddress: '1.1.1.1',
        })
        expect(await jobs('auth.password-reset-request')).toHaveLength(1)
    })

    it('the worker crashes right after the commit of the token: the request is done, no second token, one mail job', async () => {
        const user = await factories.makeUser(db)
        await passwordResetService.requestPasswordReset(user.email ?? '', { ipAddress: '1.1.1.1' })
        await postpone('email.password-reset')
        // Every write of the engine after the handler fails, as if the process died there.
        const crashing: Store = {
            ...pgQueueStore,
            complete: (attempt, executor) =>
                executor === undefined
                    ? Promise.reject(new Error('process died'))
                    : pgQueueStore.complete(attempt, executor),
        }
        const worker = workerFor(crashing)
        await makeAllDue()
        await worker.runOnce()
        await pool.query(
            `UPDATE jobs SET locked_until = (clock_timestamp() AT TIME ZONE 'UTC') - interval '1 second'
             WHERE status = 'running'`,
        )
        // Nothing to reap or claim for the request: it committed done with the token.
        expect(await pgQueueStore.reap({ limit: 10, reapDelayMs: 0 })).toBe(0)
        expect((await jobs('auth.password-reset-request')).map((row) => row.status)).toEqual([
            'done',
        ])
        await makeAllDue()
        expect((await workerFor().runOnce()).claimed).toBe(1) // the mail job only
        expect(await allResetTokens(user.id)).toHaveLength(1)
        expect(await pendingResetTokens(user.id)).toHaveLength(1)
        expect(await jobs('email.password-reset')).toHaveLength(1)
        expect(sent).toHaveLength(1)
    })

    it('an attempt taken over before the commit (claim_lost) leaves no token and no mail job', async () => {
        const user = await factories.makeUser(db)
        await passwordResetService.requestPasswordReset(user.email ?? '', { ipAddress: '1.1.1.1' })
        const takenOver: Store = {
            ...pgQueueStore,
            complete: async (attempt, executor) => {
                if (executor !== undefined) {
                    // Another worker took the row over between the claim and this commit.
                    await pool.query(
                        'UPDATE jobs SET claim_token = gen_random_uuid() WHERE id = $1',
                        [attempt.id],
                    )
                }
                return pgQueueStore.complete(attempt, executor)
            },
        }
        await makeAllDue()
        const summary = await workerFor(takenOver).runOnce()
        expect(summary.results).toEqual(['lost'])
        expect(await allResetTokens(user.id)).toHaveLength(0)
        expect(await jobs('email.password-reset')).toHaveLength(0)
        expect(sent).toHaveLength(0)
    })

    it('skipped_stale: a second request retires token #1 before its mail goes; only mail #2 is sent', async () => {
        const user = await factories.makeUser(db)
        await passwordResetService.requestPasswordReset(user.email ?? '', { ipAddress: '1.1.1.1' })
        await makeAllDue()
        await workerFor().runOnce() // request #1: token #1 and mail job #1
        await postpone('email.password-reset')
        await passwordResetService.requestPasswordReset(user.email ?? '', { ipAddress: '1.1.1.1' })
        // Only the request is due: were mail job #1 due too, the claim order (run_at, set per row
        // by clock_timestamp()) could send it before token #1 is retired.
        await makeDue('auth.password-reset-request')
        expect((await workerFor().runOnce()).claimed).toBe(1) // request #2: token #2 (retires #1), mail job #2
        // Request #2 done, then both mail jobs: #1 is stale, #2 is sent.
        await drain()

        const mails = await jobs('email.password-reset')
        expect(mails.map((row) => row.status)).toEqual(['done', 'done'])
        expect(sent).toHaveLength(1)
        const pending = await pendingResetTokens(user.id)
        expect(pending).toHaveLength(1)
        const { hashToken } = await import('#app/shared/auth/one-time-token.js')
        expect(pending[0]?.tokenHash).toBe(hashToken(tokenOf(sent[0]!) as never))
        expect(JSON.stringify(logged.lines)).toContain('skipped_stale')
    })

    it('mail off: forgotPassword answers the generic message; no token, no job', async () => {
        mailOff()
        const user = await factories.makeUser(db)
        const result = await passwordResetService.requestPasswordReset(user.email ?? '', {
            ipAddress: '1.1.1.1',
        })
        expect(Result.isOk(result) && result.value.message).toBe(
            'If an account with that email exists, a reset link will be sent shortly.',
        )
        expect(await jobs()).toEqual([])
        expect(await allResetTokens(user.id)).toHaveLength(0)
    })

    it('mail off: a notice is not enqueued and the action goes on', async () => {
        mailOff()
        const user = await factories.makeUser(db, { emailVerifiedAt: new Date() })
        await expect(announceMfaChange(user.id, 'enabled')).resolves.toBeUndefined()
        expect(await jobs()).toEqual([])
    })

    it('mail off: a password reset by link succeeds, with no notice job and no throw', async () => {
        const user = await factories.makeUser(db)
        await issueReset(user)
        await drain()
        const token = tokenOf(sent[0]!)
        await pool.query('DELETE FROM jobs')
        mailOff()

        const { testProofHolder } = await import('../../../test-support/audit-actor.js')
        const result = await passwordResetService.resetPassword(
            token,
            'new-password-123',
            'new-password-123',
            { ipAddress: '1.1.1.1' },
            testProofHolder('email_link'),
        )
        expect(Result.isOk(result)).toBe(true)
        expect(await jobs()).toEqual([])
    })

    it('mail off: the new sign-in notice of a login resolves, with no job and no throw', async () => {
        mailOff()
        const user = await factories.makeUser(db, { emailVerifiedAt: new Date() })
        const { notifyNewSignIn } = await import('#app/shared/auth/new-sign-in-notice.js')
        await expect(
            notifyNewSignIn(
                user.id,
                {
                    publicId: 'p'.repeat(22),
                    ip: '203.0.113.7',
                    userAgent:
                        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
                    method: 'password',
                    signedInAt: new Date().toISOString(),
                },
                { mail: true },
            ),
        ).resolves.toBeUndefined()
        expect(await jobs()).toEqual([])
    })

    it('a notice with the mail on: one sealed email.notice job, sent by the worker, then cleared', async () => {
        const user = await factories.makeUser(db, { emailVerifiedAt: new Date() })
        await announceMfaChange(user.id, 'enabled')
        const [notice] = await jobs()
        expect(notice?.name).toBe('email.notice')
        // Sealed at rest: { v, ct }, no address in the row.
        expect(notice?.payload).toMatchObject({ v: 1, ct: expect.any(String) as unknown })
        expect(JSON.stringify(notice)).not.toContain(user.email)
        await drain()
        expect(sent.map((mail) => mail.to)).toEqual([user.email])
        expect((await jobs())[0]).toMatchObject({ status: 'done', payload: null })
    })

    // --- the transport --------------------------------------------------------------------------

    it('the transport throws: the link request still succeeds, the job retries, then dies with its payload cleared; no link or address in last_error or the logs', async () => {
        const user = await factories.makeUser(db, { email: null })
        const target = factories.nextEmail()
        send.mockRejectedValue(new Error(`550 5.1.1 <${target}> mailbox unavailable`))

        const answer = await emailVerificationService.sendLinkVerificationEmail(
            user.id,
            target,
            user.sessionToken,
        )
        expect(Result.isOk(answer)).toBe(true)

        await makeAllDue()
        await workerFor().runOnce()
        const [afterFirst] = await jobs('email.verify-link')
        expect(afterFirst).toMatchObject({
            status: 'pending',
            attempts: 1,
            last_error: 'transport_error',
        })

        await drain()
        const [dead] = await jobs('email.verify-link')
        expect(dead).toMatchObject({ status: 'dead', last_error: 'transport_error', payload: null })
        expect(dead?.attempts).toBe(5)

        const [token] = await db
            .select({ tokenHash: emailLinkVerifications.tokenHash })
            .from(emailLinkVerifications)
            .where(eq(emailLinkVerifications.userId, user.id))
        expect(token).toBeDefined()
        const everything = JSON.stringify(logged.lines)
        expect(everything).not.toContain(target)
        expect(everything).not.toContain('token=')
        expect(everything).not.toContain('mailbox unavailable')

        // A dead token mail is not retried by hand: a new request makes a new token.
        const retried = await retryDeadJob(QueueJobRowId.of(dead!.id))
        expect(retried).toEqual({ status: 'payload_cleared', name: 'email.verify-link' })
    })

    it('a configuration error kills the job at once (mail_not_configured); an invalid mail with invalid_message', async () => {
        const user = await factories.makeUser(db)
        send.mockResolvedValueOnce(
            Result.err({ _tag: 'Internal', publicMessage: 'Email service is disabled' } as never),
        )
        await issueReset(user)
        await drain()
        expect((await jobs('email.password-reset'))[0]).toMatchObject({
            status: 'dead',
            attempts: 1,
            last_error: 'mail_not_configured',
        })

        await pool.query('DELETE FROM jobs')
        send.mockResolvedValueOnce(
            Result.err({
                _tag: 'BadRequest',
                message: 'At least one recipient is required',
            } as never),
        )
        await issueReset(user)
        await drain()
        expect((await jobs('email.password-reset'))[0]).toMatchObject({
            status: 'dead',
            attempts: 1,
            last_error: 'invalid_message',
        })
    })

    it('a crash after the transport accepted the mail and before done: the mail goes again (the documented duplicate)', async () => {
        const user = await factories.makeUser(db)
        await issueReset(user)
        let failOnce = true
        const flaky: Store = {
            ...pgQueueStore,
            complete: (attempt, executor) => {
                if (failOnce && executor === undefined) {
                    failOnce = false
                    return Promise.reject(new Error('process died'))
                }
                return pgQueueStore.complete(attempt, executor)
            },
        }
        await makeAllDue()
        await workerFor(flaky).runOnce()
        expect(sent).toHaveLength(1)
        await pool.query(
            `UPDATE jobs SET locked_until = (clock_timestamp() AT TIME ZONE 'UTC') - interval '1 second'
             WHERE status = 'running'`,
        )
        await drain()
        expect(sent).toHaveLength(2)
        expect(tokenOf(sent[1]!)).toBe(tokenOf(sent[0]!))
        expect((await jobs('email.password-reset'))[0]?.status).toBe('done')
    })

    it('a new request after a dead mail issues a new token and a new job', async () => {
        const user = await factories.makeUser(db)
        send.mockResolvedValueOnce(Result.err({ _tag: 'BadRequest', message: 'bad' } as never))
        await issueReset(user)
        await drain()
        const [dead] = await jobs('email.password-reset')
        expect(await retryDeadJob(QueueJobRowId.of(dead!.id))).toEqual({
            status: 'payload_cleared',
            name: 'email.password-reset',
        })
        await passwordResetService.requestPasswordReset(user.email ?? '', { ipAddress: '1.1.1.1' })
        await drain()
        expect(await allResetTokens(user.id)).toHaveLength(2)
        expect(await pendingResetTokens(user.id)).toHaveLength(1)
        expect(sent).toHaveLength(1)
    })

    it('the registration mail arrives through the queue', async () => {
        const user = await factories.makeUser(db, { emailVerifiedAt: null })
        await emailVerificationService.sendVerificationEmailAfterRegistration(user.id)
        expect((await jobs()).map((row) => row.name)).toEqual(['email.verify-registration'])
        await drain()
        expect(sent.map((mail) => mail.to)).toEqual([user.email])
        expect(sent[0]?.text).toContain('https://app.example.com/verify-email?token=')
    })
})
