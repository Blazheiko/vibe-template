import { type } from '@arktype/type'
import { sql } from 'drizzle-orm'
import pg from 'pg'
import { afterAll, beforeEach, expect, it, vi } from 'vitest'

import { hasPg } from '../../test-support/pg-test-db.js'
import { describeIf } from '../../test-support/describe-if.js'
import { waitForLockWaiters } from '../../test-support/race-barrier.js'
import type { DbExecutor } from '#database/transaction.js'
import type { ClaimedJob } from '#vendor/queue/store.js'

vi.mock('#logger', () => ({
    default: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))

const { PAYLOAD_K1, DEDUPE } = vi.hoisted(() => {
    const keys = {
        PAYLOAD_K1: `k1:${Buffer.alloc(32, 1).toString('base64')}`,
        DEDUPE: Buffer.alloc(32, 9).toString('base64'),
    }
    // No worker in this process: enqueue writes the table all the same.
    process.env['QUEUE_ENABLED'] = 'false'
    process.env['QUEUE_PAYLOAD_KEYS'] = keys.PAYLOAD_K1
    process.env['QUEUE_DEDUPE_KEY'] = keys.DEDUPE
    return keys
})

// feat-448: the `jobs` table under the PG store and enqueue, on a real PostgreSQL. The worker
// flows over this store are in queue-worker.pg.test.ts.

interface JobRow {
    id: string
    name: string
    status: string
    payload: unknown
    payload_key_id: string | null
    sensitive: boolean
    claim_token: string | null
    attempts: number
    max_attempts: number
    timeout_ms: number
    run_at: string
    locked_until: string | null
    last_error: string | null
    dedupe_key: string | null
    finished_at: string | null
}

describeIf(hasPg)('queue store on PostgreSQL', async () => {
    const { pool } = await import('#database/db.js')
    const { connectionOptions } = await import('#database/pool-options.js')
    const { withTransaction } = await import('#database/transaction.js')
    const { defineAppQueueJob } = await import('./define-queue-job.js')
    const { enqueue } = await import('./queue-service.js')
    const { pgQueueStore } = await import('./queue-repository.js')
    const { hmacDedupeKey } = await import('#vendor/queue/payload.js')

    const handle = (): Promise<undefined> => Promise.resolve(undefined)
    const payload = type({ to: 'string' })
    const plain = defineAppQueueJob({ name: 'test.plain', payload, handle })
    const other = defineAppQueueJob({ name: 'test.other', payload, handle })
    const slow = defineAppQueueJob({ name: 'test.slow', payload, handle, timeout: '5m' })
    const secret = defineAppQueueJob({
        name: 'test.secret',
        payload,
        handle,
        sensitive: true,
        dedupeHmac: true,
    })

    const rowOf = async (id: string | bigint): Promise<JobRow> => {
        const { rows } = await pool.query<JobRow>(
            `SELECT id::text, name, status, payload, payload_key_id, sensitive, claim_token::text,
                attempts, max_attempts, timeout_ms, run_at::text, locked_until::text, last_error,
                dedupe_key, finished_at::text
             FROM jobs WHERE id = $1`,
            [String(id)],
        )
        const [row] = rows
        if (row === undefined) throw new Error(`no job ${String(id)}`)
        return row
    }
    const count = async (): Promise<number> => {
        const { rows } = await pool.query<{ n: number }>('SELECT count(*)::int AS n FROM jobs')
        return rows[0]?.n ?? 0
    }
    const expireLock = async (id: string): Promise<void> => {
        await pool.query(
            `UPDATE jobs SET locked_until = (clock_timestamp() AT TIME ZONE 'UTC') - interval '1 second'
             WHERE id = $1`,
            [id],
        )
    }
    const enqueued = async (
        ...args: Parameters<typeof enqueue<{ to: string }>>
    ): Promise<string> => {
        const result = await enqueue(...args)
        if (!result.enqueued) throw new Error('not enqueued')
        return String(result.id)
    }
    const claimOne = async (names: string[] = ['test.plain'], marginMs = 0) => {
        const [claimed] = await pgQueueStore.claim({ names, limit: 1, marginMs })
        if (claimed === undefined) throw new Error('nothing claimed')
        return claimed
    }

    beforeEach(async () => {
        await pool.query('DELETE FROM jobs')
    })
    afterAll(async () => {
        await pool.query('DELETE FROM jobs')
        await pool.end()
    })

    it('a job enqueued in a transaction that rolls back leaves no row; a commit shows it', async () => {
        await expect(
            withTransaction(async (tx) => {
                await enqueue(plain, { to: 'a' }, { tx })
                throw new Error('rollback')
            }),
        ).rejects.toThrow('rollback')
        expect(await count()).toBe(0)

        await withTransaction(async (tx) => {
            await enqueue(plain, { to: 'b' }, { tx })
            // Not visible to the workers before the commit.
            expect(
                await pgQueueStore.claim({ names: ['test.plain'], limit: 5, marginMs: 0 }),
            ).toEqual([])
        })
        expect(await count()).toBe(1)
    })

    it('QUEUE_ENABLED=false: enqueue still writes the row', async () => {
        const { default: queueConfig } = await import('#config/queue.js')
        expect(queueConfig.enabled).toBe(false)
        await enqueue(plain, { to: 'a' })
        expect(await count()).toBe(1)
    })

    it('enqueue takes the DbExecutor a repository-style service passes on', async () => {
        const fromService = (executor: DbExecutor) => enqueue(plain, { to: 'x' }, { tx: executor })
        await withTransaction(async (tx) => {
            expect((await fromService(tx)).enqueued).toBe(true)
        })
        expect(await count()).toBe(1)
    })

    it('stores a new row pending, with the timeout and attempts of its type', async () => {
        const id = await enqueued(slow, { to: 'a' })
        expect(await rowOf(id)).toMatchObject({
            name: 'test.slow',
            status: 'pending',
            payload: { to: 'a' },
            sensitive: false,
            attempts: 0,
            max_attempts: 5,
            timeout_ms: 300_000,
            claim_token: null,
            locked_until: null,
        })
    })

    it('two workers claiming at once never take one row', async () => {
        for (let i = 0; i < 20; i += 1) await enqueue(plain, { to: String(i) })
        // The barrier: a table lock both claims queue behind, released only once both wait, so
        // they run against the same pending rows at once. Without FOR UPDATE SKIP LOCKED the second
        // UPDATE would wait for the first one's row locks and then update the same rows again.
        const barrier = new pg.Client(connectionOptions)
        await barrier.connect()
        await barrier.query('BEGIN')
        await barrier.query('LOCK TABLE jobs IN SHARE ROW EXCLUSIVE MODE')
        const claims: Promise<ClaimedJob[][]> = Promise.all([
            pgQueueStore.claim({ names: ['test.plain'], limit: 15, marginMs: 0 }),
            pgQueueStore.claim({ names: ['test.plain'], limit: 15, marginMs: 0 }),
        ])
        try {
            await waitForLockWaiters((query) => pool.query(query), 2)
        } finally {
            await barrier.query('COMMIT')
            await barrier.end()
        }
        const ids = (await claims).flat().map((job) => job.id)
        expect(new Set(ids).size).toBe(ids.length)
        expect(ids).toHaveLength(20)
        const { rows } = await pool.query<{ attempts: number; n: number }>(
            'SELECT attempts, count(*)::int AS n FROM jobs GROUP BY attempts',
        )
        expect(rows).toEqual([{ attempts: 1, n: 20 }])
    })

    it('a claim skips a row another worker has locked instead of waiting for it', async () => {
        const first = await enqueued(plain, { to: 'a' })
        const second = await enqueued(plain, { to: 'b' })
        const holder = new pg.Client(connectionOptions)
        await holder.connect()
        try {
            await holder.query('BEGIN')
            await holder.query('SELECT id FROM jobs WHERE id = $1 FOR UPDATE', [first])
            const claimed = await pgQueueStore.claim({
                names: ['test.plain'],
                limit: 2,
                marginMs: 0,
            })
            expect(claimed.map((job) => job.id)).toEqual([second])
        } finally {
            await holder.query('ROLLBACK')
            await holder.end()
        }
    })

    it('never claims a job of a name it does not run, and counts it', async () => {
        await enqueue(other, { to: 'a' })
        expect(await pgQueueStore.claim({ names: ['test.plain'], limit: 5, marginMs: 0 })).toEqual(
            [],
        )
        expect(await pgQueueStore.countPendingOutside(['test.plain'])).toBe(1)
        expect(await pgQueueStore.countPendingOutside(['test.plain', 'test.other'])).toBe(0)
    })

    it('jobs of different timeouts claimed in one batch get their own locks', async () => {
        const fast = await enqueued(plain, { to: 'a' })
        const long = await enqueued(slow, { to: 'b' })
        const claimed = await pgQueueStore.claim({
            names: ['test.plain', 'test.slow'],
            limit: 5,
            marginMs: 10_000,
        })
        expect(claimed).toHaveLength(2)
        const { rows } = await pool.query<{ id: string; lock_s: number }>(
            `SELECT id::text, extract(epoch FROM locked_until - (clock_timestamp() AT TIME ZONE 'UTC'))::float AS lock_s
             FROM jobs WHERE id IN ($1, $2)`,
            [fast, long],
        )
        const lock = new Map(rows.map((row) => [row.id, row.lock_s]))
        // 60 s + 10 s and 300 s + 10 s, minus the few ms since the claim.
        expect(lock.get(fast)).toBeGreaterThan(65)
        expect(lock.get(fast)).toBeLessThanOrEqual(70)
        expect(lock.get(long)).toBeGreaterThan(305)
        expect(lock.get(long)).toBeLessThanOrEqual(310)
    })

    it('the key case: a late done, retry or dead of a reaped attempt changes nothing', async () => {
        const id = await enqueued(plain, { to: 'a' })
        const a = await claimOne()
        await expireLock(id)
        expect(await pgQueueStore.reap({ limit: 10, reapDelayMs: 0 })).toBe(1)
        const b = await claimOne()
        expect(b.claimToken).not.toBe(a.claimToken)
        const left = await rowOf(id)
        expect(left).toMatchObject({ status: 'running', attempts: 2, claim_token: b.claimToken })

        const attemptA = { id: a.id, claimToken: a.claimToken }
        expect(await pgQueueStore.complete(attemptA)).toBe(false)
        expect(await pgQueueStore.retry(attemptA, { delayMs: 0, error: 'late' })).toBe(false)
        expect(await pgQueueStore.kill(attemptA, { error: 'late' })).toBe(false)
        expect(await pgQueueStore.extend(attemptA, { lockForMs: 60_000 })).toBe(false)
        expect(await rowOf(id)).toEqual(left)

        expect(await pgQueueStore.complete({ id: b.id, claimToken: b.claimToken })).toBe(true)
        expect(await rowOf(id)).toMatchObject({ status: 'done', attempts: 2, claim_token: null })
    })

    it('reap: a row with attempts left goes back to pending after the delay, the last one dies', async () => {
        const kept = await enqueued(plain, { to: 'a' })
        await claimOne()
        await expireLock(kept)
        const before = await rowOf(kept)

        const last = await enqueued(
            defineAppQueueJob({ name: 'test.once', payload, handle, maxAttempts: 1 }),
            {
                to: 'b',
            },
        )
        await claimOne(['test.once'])
        await expireLock(last)
        const lastBefore = await rowOf(last)

        expect(await pgQueueStore.reap({ limit: 10, reapDelayMs: 30_000 })).toBe(2)

        const back = await rowOf(kept)
        expect(back).toMatchObject({
            status: 'pending',
            last_error: 'abandoned',
            claim_token: null,
            locked_until: null,
            attempts: 1,
        })
        const { rows } = await pool.query<{ delay_s: number }>(
            `SELECT extract(epoch FROM run_at - (clock_timestamp() AT TIME ZONE 'UTC'))::float AS delay_s
             FROM jobs WHERE id = $1`,
            [kept],
        )
        expect(rows[0]?.delay_s).toBeGreaterThan(25)
        expect(rows[0]?.delay_s).toBeLessThanOrEqual(30)
        expect(before.run_at).not.toBe(back.run_at)

        const dead = await rowOf(last)
        expect(dead).toMatchObject({
            status: 'dead',
            last_error: 'abandoned',
            locked_until: null,
            claim_token: null,
            attempts: 1,
            run_at: lastBefore.run_at,
        })
        expect(dead.finished_at).not.toBeNull()
    })

    it('a dedupe key turns away a second open job of the same type, not of another type', async () => {
        expect((await enqueue(plain, { to: 'a' }, { dedupeKey: 'k' })).enqueued).toBe(true)
        expect(await enqueue(plain, { to: 'b' }, { dedupeKey: 'k' })).toEqual({ enqueued: false })
        expect((await enqueue(other, { to: 'c' }, { dedupeKey: 'k' })).enqueued).toBe(true)
        expect(await count()).toBe(2)
    })

    it('a done or dead job loses its dedupe key, which can be used again', async () => {
        const id = await enqueued(plain, { to: 'a' }, { dedupeKey: 'k' })
        const claimed = await claimOne()
        await pgQueueStore.complete({ id: claimed.id, claimToken: claimed.claimToken })
        expect((await rowOf(id)).dedupe_key).toBeNull()
        const again = await enqueued(plain, { to: 'b' }, { dedupeKey: 'k' })
        const second = await claimOne()
        await pgQueueStore.kill({ id: second.id, claimToken: second.claimToken }, { error: 'x' })
        expect((await rowOf(again)).dedupe_key).toBeNull()
        expect((await enqueue(plain, { to: 'c' }, { dedupeKey: 'k' })).enqueued).toBe(true)
    })

    it('a duplicate in the caller transaction answers enqueued: false and the transaction commits', async () => {
        await enqueue(plain, { to: 'a' }, { dedupeKey: 'k' })
        await pool.query('CREATE TABLE IF NOT EXISTS queue_test_marks (mark text)')
        const result = await withTransaction(async (tx) => {
            await tx.execute(sql`INSERT INTO queue_test_marks VALUES ('kept')`)
            return enqueue(plain, { to: 'b' }, { tx, dedupeKey: 'k' })
        })
        expect(result).toEqual({ enqueued: false })
        const { rows } = await pool.query<{ mark: string }>('SELECT mark FROM queue_test_marks')
        expect(rows.map((row) => row.mark)).toEqual(['kept'])
        await pool.query('DROP TABLE queue_test_marks')
    })

    it('a sensitive payload is stored sealed with its key id, and cleared once done or dead', async () => {
        const id = await enqueued(secret, { to: 'a@example.com' })
        const stored = await rowOf(id)
        expect(stored.payload).toEqual({ v: 1, ct: expect.any(String) })
        expect(JSON.stringify(stored.payload)).not.toContain('a@example.com')
        expect(stored).toMatchObject({ payload_key_id: 'k1', sensitive: true })

        const claimed = await claimOne(['test.secret'])
        await pgQueueStore.complete({ id: claimed.id, claimToken: claimed.claimToken })
        expect(await rowOf(id)).toMatchObject({
            status: 'done',
            payload: null,
            payload_key_id: null,
        })

        const deadId = await enqueued(secret, { to: 'b@example.com' })
        const dying = await claimOne(['test.secret'])
        await pgQueueStore.kill(
            { id: dying.id, claimToken: dying.claimToken },
            { error: 'timeout' },
        )
        expect(await rowOf(deadId)).toMatchObject({
            status: 'dead',
            payload: null,
            payload_key_id: null,
            last_error: 'timeout',
        })
    })

    it('a personal dedupe key is stored as its HMAC with QUEUE_DEDUPE_KEY', async () => {
        const id = await enqueued(secret, { to: 'a' }, { dedupeKey: 'a@example.com' })
        expect((await rowOf(id)).dedupe_key).toBe(
            hmacDedupeKey(Buffer.from(DEDUPE, 'base64'), 'a@example.com'),
        )
        expect(PAYLOAD_K1.startsWith('k1:')).toBe(true)
    })

    it('enqueue at a later runAt is not due before it', async () => {
        await enqueue(plain, { to: 'a' }, { runAt: new Date(Date.now() + 60_000) })
        expect(await pgQueueStore.claim({ names: ['test.plain'], limit: 5, marginMs: 0 })).toEqual(
            [],
        )
    })

    it('uses the database clock, not the start of the transaction, for enqueue', async () => {
        const behind = await withTransaction(async (tx) => {
            await tx.execute(sql`SELECT pg_sleep(0.3)`)
            await enqueue(plain, { to: 'a' }, { tx })
            const result = await tx.execute<{ s: number }>(
                sql`SELECT extract(epoch FROM created_at - (now() AT TIME ZONE 'UTC'))::float AS s FROM jobs`,
            )
            return result.rows[0]?.s ?? 0
        })
        // now() is the start of the transaction; the row was stamped after the sleep.
        expect(behind).toBeGreaterThanOrEqual(0.29)
    })
})
