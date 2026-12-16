import { type } from '@arktype/type'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'

import { hasPg } from '../../test-support/pg-test-db.js'
import { describeIf } from '../../test-support/describe-if.js'
import type { AnyAppQueueJob } from './define-queue-job.js'

vi.mock('#logger', () => ({
    default: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))

const { K1, K2 } = vi.hoisted(() => {
    const keys = {
        K1: `k1:${Buffer.alloc(32, 1).toString('base64')}`,
        K2: `k2:${Buffer.alloc(32, 2).toString('base64')}`,
    }
    process.env['QUEUE_PAYLOAD_KEYS'] = keys.K1
    process.env['QUEUE_DEDUPE_KEY'] = Buffer.alloc(32, 9).toString('base64')
    return keys
})

// feat-448: the worker over the PG store on a real PostgreSQL: how attempts are counted, the
// transactional completion, sealed payloads and their key rotation, retention and queue:retry.

describeIf(hasPg)('queue worker on PostgreSQL', async () => {
    const { pool } = await import('#database/db.js')
    const { withTransaction } = await import('#database/transaction.js')
    const { withTransactionResult } = await import('#app/shared/db/transaction-result.js')
    const { defineAppQueueJob, completeJobIn } = await import('./define-queue-job.js')
    const { enqueue, retryDeadJob } = await import('./queue-service.js')
    const { pgQueueStore } = await import('./queue-repository.js')
    const { queueSecretBox } = await import('./queue-keys.js')
    const { queueRetentionService } = await import('./queue-retention-service.js')
    const { createQueueWorker } = await import('#vendor/queue/worker.js')
    const { QueueJobRowId } = await import('#app/shared/domain/ids.js')

    const payload = type({ to: 'string' })
    const quiet = () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() })
    const workerFor = (
        jobs: readonly AnyAppQueueJob[],
        extra: { marginMs?: number; reapDelayMs?: number } = {},
    ) =>
        createQueueWorker({
            store: pgQueueStore,
            jobs,
            concurrency: 4,
            pollMs: 50,
            secretBox: queueSecretBox(),
            logger: quiet(),
            reporter: { captureException: vi.fn() },
            random: () => 0.5,
            ...extra,
        })

    const status = async (id: string | bigint) => {
        const { rows } = await pool.query<{
            status: string
            attempts: number
            last_error: string | null
            payload: unknown
            payload_key_id: string | null
        }>('SELECT status, attempts, last_error, payload, payload_key_id FROM jobs WHERE id = $1', [
            String(id),
        ])
        return rows[0]
    }
    const makeDue = async (id: string | bigint): Promise<void> => {
        await pool.query(
            `UPDATE jobs SET run_at = (clock_timestamp() AT TIME ZONE 'UTC') - interval '1 second' WHERE id = $1`,
            [String(id)],
        )
    }
    const expireLock = async (id: string | bigint): Promise<void> => {
        await pool.query(
            `UPDATE jobs SET locked_until = (clock_timestamp() AT TIME ZONE 'UTC') - interval '1 second' WHERE id = $1`,
            [String(id)],
        )
    }
    const idOf = (result: Awaited<ReturnType<typeof enqueue>>): bigint => {
        if (!result.enqueued) throw new Error('not enqueued')
        return result.id
    }
    const effects = async (): Promise<string[]> => {
        const { rows } = await pool.query<{ mark: string }>(
            'SELECT mark FROM queue_test_effects ORDER BY mark',
        )
        return rows.map((row) => row.mark)
    }

    beforeAll(async () => {
        await pool.query('CREATE TABLE IF NOT EXISTS queue_test_effects (mark text)')
    })
    beforeEach(async () => {
        await pool.query('DELETE FROM jobs')
        await pool.query('DELETE FROM queue_test_effects')
    })
    afterAll(async () => {
        await pool.query('DROP TABLE IF EXISTS queue_test_effects')
        await pool.query('DELETE FROM jobs')
        await pool.end()
    })

    it('maxAttempts 1: exactly one handler call, then dead', async () => {
        const handle = vi.fn(() => Promise.reject(new Error('boom')))
        const once = defineAppQueueJob({ name: 'test.once', payload, handle, maxAttempts: 1 })
        const id = idOf(await enqueue(once, { to: 'a' }))
        const worker = workerFor([once])
        expect((await worker.runOnce()).results).toEqual(['dead'])
        await makeDue(id)
        expect((await worker.runOnce()).claimed).toBe(0)
        expect(handle).toHaveBeenCalledTimes(1)
        expect(await status(id)).toMatchObject({ status: 'dead', attempts: 1 })
    })

    it('maxAttempts 3 and three failures: three calls, then dead', async () => {
        const handle = vi.fn(() => Promise.reject(new Error('boom')))
        const thrice = defineAppQueueJob({ name: 'test.thrice', payload, handle, maxAttempts: 3 })
        const id = idOf(await enqueue(thrice, { to: 'a' }))
        const worker = workerFor([thrice])
        const results: string[] = []
        for (let i = 0; i < 4; i += 1) {
            await makeDue(id)
            results.push(...(await worker.runOnce()).results)
        }
        expect(results).toEqual(['retried', 'retried', 'dead'])
        expect(handle).toHaveBeenCalledTimes(3)
        expect(await status(id)).toMatchObject({ status: 'dead', attempts: 3 })
    })

    it('a job that fails twice passes on its third attempt', async () => {
        let calls = 0
        const flaky = defineAppQueueJob({
            name: 'test.flaky',
            payload,
            maxAttempts: 3,
            handle: () => {
                calls += 1
                return calls < 3
                    ? Promise.reject(new Error(`fail ${String(calls)}`))
                    : Promise.resolve(undefined)
            },
        })
        const id = idOf(await enqueue(flaky, { to: 'a' }))
        const worker = workerFor([flaky])
        const results: string[] = []
        for (let i = 0; i < 3; i += 1) {
            await makeDue(id)
            results.push(...(await worker.runOnce()).results)
        }
        expect(results).toEqual(['retried', 'retried', 'done'])
        expect(await status(id)).toMatchObject({ status: 'done', attempts: 3, last_error: null })
    })

    it('a worker that dies on the last attempt: the reap marks it dead without a handler call', async () => {
        const handle = vi.fn(() => Promise.resolve(undefined))
        const twice = defineAppQueueJob({ name: 'test.twice', payload, handle, maxAttempts: 2 })
        const id = idOf(await enqueue(twice, { to: 'a' }))
        // Two attempts taken by workers that died: claimed, never finished.
        for (let i = 0; i < 2; i += 1) {
            await makeDue(id)
            await pgQueueStore.claim({ names: ['test.twice'], limit: 1, marginMs: 0 })
            await expireLock(id)
            await pgQueueStore.reap({ limit: 10, reapDelayMs: 0 })
        }
        const summary = await workerFor([twice]).runOnce()
        expect(summary.claimed).toBe(0)
        expect(handle).not.toHaveBeenCalled()
        expect(await status(id)).toMatchObject({
            status: 'dead',
            attempts: 2,
            last_error: 'abandoned',
        })
    })

    it('completeIn: a crash right after the commit leaves the job done, with no second call', async () => {
        const handle = vi.fn()
        const committing = defineAppQueueJob({
            name: 'test.commit',
            payload,
            handle: async (_payload, ctx) => {
                handle()
                await withTransaction(async (tx) => {
                    await tx.execute(sql`INSERT INTO queue_test_effects VALUES ('effect')`)
                    const done = await ctx.completeIn(tx)
                    if (!done.ok) throw new Error('claim lost')
                })
                // The worker dies here, after the commit, before any write of the engine.
                throw new Error('crash after commit')
            },
        })
        const id = idOf(await enqueue(committing, { to: 'a' }))
        expect((await workerFor([committing]).runOnce()).results).toEqual(['done'])
        await expireLock(id)
        await makeDue(id)
        expect(await pgQueueStore.reap({ limit: 10, reapDelayMs: 0 })).toBe(0)
        expect((await workerFor([committing]).runOnce()).claimed).toBe(0)
        expect(handle).toHaveBeenCalledTimes(1)
        expect(await status(id)).toMatchObject({ status: 'done', attempts: 1 })
        expect(await effects()).toEqual(['effect'])
    })

    it('completeIn on an attempt taken over before the commit: claim_lost, every change rolled back', async () => {
        let answer: unknown
        const committing = defineAppQueueJob({
            name: 'test.taken',
            payload,
            handle: async (_payload, ctx) => {
                answer = await withTransactionResult(async (tx) => {
                    await tx.execute(sql`INSERT INTO queue_test_effects VALUES ('effect')`)
                    // Another worker took the attempt over meanwhile.
                    await pool.query(
                        'UPDATE jobs SET claim_token = gen_random_uuid() WHERE id = $1',
                        [ctx.id],
                    )
                    return completeJobIn(ctx, tx)
                })
                return undefined
            },
        })
        const id = idOf(await enqueue(committing, { to: 'a' }))
        expect((await workerFor([committing]).runOnce()).results).toEqual(['lost'])
        expect(answer).toMatchObject({
            status: 'error',
            error: { _tag: 'Conflict', message: 'claim_lost' },
        })
        expect(await effects()).toEqual([])
        expect(await status(id)).toMatchObject({ status: 'running', attempts: 1 })
    })

    it('a sealed payload copied to a job of another name does not open (AAD): dead, no call', async () => {
        const handle = vi.fn(() => Promise.resolve(undefined))
        const source = defineAppQueueJob({
            name: 'test.secret-a',
            payload,
            handle,
            sensitive: true,
        })
        const target = defineAppQueueJob({
            name: 'test.secret-b',
            payload,
            handle,
            sensitive: true,
        })
        const from = idOf(await enqueue(source, { to: 'a@example.com' }))
        const to = idOf(await enqueue(target, { to: 'b@example.com' }))
        await pool.query(
            `UPDATE jobs SET payload = (SELECT payload FROM jobs WHERE id = $1) WHERE id = $2`,
            [String(from), String(to)],
        )
        expect((await workerFor([target]).runOnce()).results).toEqual(['dead'])
        expect(handle).not.toHaveBeenCalled()
        expect(await status(to)).toMatchObject({
            status: 'dead',
            last_error: 'invalid_payload',
            payload: null,
            payload_key_id: null,
        })
    })

    it('a payload key not held by this process: released with its payload and attempts, opened later', async () => {
        const handle = vi.fn(() => Promise.resolve(undefined))
        const secret = defineAppQueueJob({
            name: 'test.secret-k1',
            payload,
            handle,
            sensitive: true,
        })
        const id = idOf(await enqueue(secret, { to: 'a@example.com' }))
        expect((await status(id))?.payload_key_id).toBe('k1')
        const { createSecretBox } = await import('#vendor/utils/crypto/secret-box.js')
        const onlyK2 = createSecretBox([{ id: 'k2', key: Buffer.alloc(32, 2) }])
        const without = createQueueWorker({
            store: pgQueueStore,
            jobs: [secret],
            concurrency: 4,
            pollMs: 50,
            secretBox: onlyK2,
            logger: quiet(),
            reporter: { captureException: vi.fn() },
        })
        expect((await without.runOnce()).results).toEqual(['released'])
        expect(await status(id)).toMatchObject({
            status: 'pending',
            attempts: 0,
            last_error: 'key_unavailable',
            payload_key_id: 'k1',
            payload: { v: 1, ct: expect.any(String) },
        })
        expect(handle).not.toHaveBeenCalled()
        await makeDue(id)
        expect((await workerFor([secret]).runOnce()).results).toEqual(['done'])
        expect(handle).toHaveBeenCalledTimes(1)
        expect(await status(id)).toMatchObject({ status: 'done', attempts: 1 })
    })

    it('rotation: a dedupe key still matches after QUEUE_PAYLOAD_KEYS rotates; old and new payloads open', async () => {
        const seen: string[] = []
        const define = (factory: typeof defineAppQueueJob) =>
            factory({
                name: 'test.reset-request',
                payload,
                sensitive: true,
                dedupeHmac: true,
                handle: (job) => {
                    seen.push(job.to)
                    return Promise.resolve(undefined)
                },
            })
        const before = define(defineAppQueueJob)
        const oldId = idOf(
            await enqueue(before, { to: 'a@example.com' }, { dedupeKey: 'a@example.com' }),
        )
        expect((await status(oldId))?.payload_key_id).toBe('k1')

        // The rotation: a new process reads `k2,k1` (the first key seals, both open).
        vi.resetModules()
        process.env['QUEUE_PAYLOAD_KEYS'] = `${K2},${K1}`
        const rotated = {
            service: await import('./queue-service.js'),
            define: (await import('./define-queue-job.js')).defineAppQueueJob,
            keys: await import('./queue-keys.js'),
            repo: await import('./queue-repository.js'),
            db: await import('#database/db.js'),
        }
        try {
            const after = define(rotated.define)
            expect(
                await rotated.service.enqueue(
                    after,
                    { to: 'a@example.com' },
                    { dedupeKey: 'a@example.com' },
                ),
            ).toEqual({ enqueued: false })
            const fresh = await rotated.service.enqueue(
                after,
                { to: 'b@example.com' },
                { dedupeKey: 'b@example.com' },
            )
            if (!fresh.enqueued) throw new Error('not enqueued')
            expect((await status(fresh.id))?.payload_key_id).toBe('k2')

            const worker = createQueueWorker({
                store: rotated.repo.pgQueueStore,
                jobs: [after],
                concurrency: 4,
                pollMs: 50,
                secretBox: rotated.keys.queueSecretBox(),
                logger: quiet(),
                reporter: { captureException: vi.fn() },
            })
            expect((await worker.runOnce()).results).toEqual(['done', 'done'])
            expect(seen.sort()).toEqual(['a@example.com', 'b@example.com'])
        } finally {
            process.env['QUEUE_PAYLOAD_KEYS'] = K1
            await rotated.db.pool.end()
        }
    })

    it('retention deletes done and dead jobs past their own retention, nothing open', async () => {
        const plain = defineAppQueueJob({
            name: 'test.kept',
            payload,
            handle: () => Promise.resolve(undefined),
        })
        const ids = await Promise.all(
            ['done-old', 'done-new', 'dead-old', 'dead-mid', 'pending'].map(async (to) =>
                idOf(await enqueue(plain, { to })),
            ),
        )
        const [doneOld, doneNew, deadOld, deadMid, pending] = ids.map(String)
        const finish = (id: string | undefined, state: string, daysAgo: number) =>
            pool.query(
                `UPDATE jobs SET status = $2, finished_at = (clock_timestamp() AT TIME ZONE 'UTC') - make_interval(days => $3) WHERE id = $1`,
                [id, state, daysAgo],
            )
        await finish(doneOld, 'done', 10)
        await finish(doneNew, 'done', 2)
        await finish(deadOld, 'dead', 40)
        await finish(deadMid, 'dead', 10)
        const DAY = 24 * 60 * 60 * 1000
        const now = Date.now()
        const options = {
            doneBefore: new Date(now - 7 * DAY),
            deadBefore: new Date(now - 30 * DAY),
            batchSize: 1,
        }
        expect(await queueRetentionService.purge({ ...options, dryRun: true })).toEqual({
            matched: 2,
            changed: 0,
        })
        expect(await queueRetentionService.purge({ ...options, dryRun: false })).toEqual({
            matched: 2,
            changed: 2,
        })
        const { rows } = await pool.query<{ id: string }>('SELECT id::text FROM jobs ORDER BY id')
        expect(rows.map((row) => row.id).sort()).toEqual([doneNew, deadMid, pending].sort())
    })

    it('queue:retry puts a dead plain job back; a dead sensitive one is refused (payload cleared)', async () => {
        const failing = () =>
            Promise.resolve({
                outcome: 'fail' as const,
                retry: false as const,
                code: 'invalid_message' as const,
            })
        const plainJob = defineAppQueueJob({
            name: 'test.retry-plain',
            payload,
            maxAttempts: 2,
            handle: failing,
        })
        const secretJob = defineAppQueueJob({
            name: 'test.retry-secret',
            payload,
            sensitive: true,
            handle: failing,
        })
        const plainId = idOf(await enqueue(plainJob, { to: 'a' }))
        const secretId = idOf(await enqueue(secretJob, { to: 'b' }))
        await workerFor([plainJob, secretJob]).runOnce()

        expect(await retryDeadJob(QueueJobRowId.of(plainId))).toEqual({
            status: 'requeued',
            name: 'test.retry-plain',
        })
        expect(await status(plainId)).toMatchObject({
            status: 'pending',
            attempts: 0,
            payload: { to: 'a' },
        })
        expect(await retryDeadJob(QueueJobRowId.of(plainId))).toEqual({
            status: 'not_dead',
            current: 'pending',
        })
        expect(await retryDeadJob(QueueJobRowId.of(secretId))).toEqual({
            status: 'payload_cleared',
            name: 'test.retry-secret',
        })
        expect(await retryDeadJob(QueueJobRowId.of(999_999n))).toEqual({ status: 'not_found' })
    })
})
