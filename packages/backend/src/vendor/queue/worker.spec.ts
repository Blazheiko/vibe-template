import { type } from '@arktype/type'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createSecretBox } from '#vendor/utils/crypto/secret-box.js'

import { defineQueueJob, QueueJobError, type QueueJobDefinition } from './job.js'
import { prepareJobRow } from './payload.js'
import type { AttemptRef, ClaimedJob, QueueStore } from './store.js'
import { createQueueWorker, type QueueWorkerDeps } from './worker.js'

// The engine over an in-memory store with the semantics of the PostgreSQL one (claim counts the
// attempt, every transition names it). The SQL itself, the locks and the clock of the database are
// covered by app/queue/*.pg.test.ts.

interface Row {
    id: string
    name: string
    payload: unknown
    payloadKeyId: string | null
    sensitive: boolean
    status: 'pending' | 'running' | 'done' | 'dead'
    claimToken: string | null
    attempts: number
    maxAttempts: number
    timeoutMs: number
    lockedUntil: number | null
    runAt: number
    lastError: string | null
}

const createMemoryStore = () => {
    const rows = new Map<string, Row>()
    const clock = { ms: 0 }
    let tokens = 0
    const owns = (attempt: AttemptRef): Row | undefined => {
        const row = rows.get(attempt.id)
        return row?.status === 'running' && row.claimToken === attempt.claimToken ? row : undefined
    }
    const finish = (row: Row, status: 'done' | 'dead', error: string | null): void => {
        row.status = status
        row.lastError = error
        row.claimToken = null
        row.lockedUntil = null
        if (row.sensitive) {
            row.payload = null
            row.payloadKeyId = null
        }
    }
    const store: QueueStore<string> & { completedVia: string[] } = {
        completedVia: [],
        reap({ reapDelayMs }) {
            let n = 0
            for (const row of rows.values()) {
                if (row.status !== 'running' || (row.lockedUntil ?? 0) >= clock.ms) continue
                n += 1
                if (row.attempts >= row.maxAttempts) finish(row, 'dead', 'abandoned')
                else {
                    row.status = 'pending'
                    row.lastError = 'abandoned'
                    row.runAt = clock.ms + reapDelayMs
                    row.claimToken = null
                    row.lockedUntil = null
                }
            }
            return Promise.resolve(n)
        },
        claim({ names, limit, marginMs }) {
            const due = [...rows.values()]
                .filter((r) => r.status === 'pending' && r.runAt <= clock.ms)
                .filter((r) => names.includes(r.name))
                .sort((a, b) => a.runAt - b.runAt)
                .slice(0, limit)
            return Promise.resolve(
                due.map((row): ClaimedJob => {
                    tokens += 1
                    row.status = 'running'
                    row.claimToken = `t${String(tokens)}`
                    row.attempts += 1
                    row.lockedUntil = clock.ms + row.timeoutMs + marginMs
                    return {
                        id: row.id,
                        name: row.name,
                        payload: row.payload,
                        payloadKeyId: row.payloadKeyId,
                        claimToken: row.claimToken,
                        attempts: row.attempts,
                        maxAttempts: row.maxAttempts,
                        timeoutMs: row.timeoutMs,
                    }
                }),
            )
        },
        complete(attempt, executor) {
            const row = owns(attempt)
            if (row === undefined) return Promise.resolve(false)
            if (executor !== undefined) store.completedVia.push(executor)
            finish(row, 'done', null)
            return Promise.resolve(true)
        },
        retry(attempt, { delayMs, error }) {
            const row = owns(attempt)
            if (row === undefined) return Promise.resolve(false)
            row.status = 'pending'
            row.lastError = error
            row.runAt = clock.ms + delayMs
            row.claimToken = null
            row.lockedUntil = null
            return Promise.resolve(true)
        },
        release(attempt, { delayMs, error }) {
            const row = owns(attempt)
            if (row === undefined) return Promise.resolve(false)
            row.status = 'pending'
            row.lastError = error
            row.attempts = Math.max(0, row.attempts - 1)
            row.runAt = clock.ms + delayMs
            row.claimToken = null
            row.lockedUntil = null
            return Promise.resolve(true)
        },
        kill(attempt, { error }) {
            const row = owns(attempt)
            if (row === undefined) return Promise.resolve(false)
            finish(row, 'dead', error)
            return Promise.resolve(true)
        },
        extend(attempt, { lockForMs }) {
            const row = owns(attempt)
            if (row === undefined) return Promise.resolve(false)
            row.lockedUntil = clock.ms + lockForMs
            return Promise.resolve(true)
        },
        countPendingOutside(names) {
            return Promise.resolve(
                [...rows.values()].filter((r) => r.status === 'pending' && !names.includes(r.name))
                    .length,
            )
        },
    }
    const add = <P>(
        job: ReturnType<typeof defineQueueJob<P, string>>,
        payload: P,
        box: ReturnType<typeof createSecretBox> | null = null,
    ): Row => {
        const prepared = prepareJobRow(job, payload, { box, dedupeHmacKey: null })
        const row: Row = {
            id: String(rows.size + 1),
            name: prepared.name,
            payload: prepared.payload,
            payloadKeyId: prepared.payloadKeyId,
            sensitive: prepared.sensitive,
            status: 'pending',
            claimToken: null,
            attempts: 0,
            maxAttempts: prepared.maxAttempts,
            timeoutMs: prepared.timeoutMs,
            lockedUntil: null,
            runAt: clock.ms,
            lastError: null,
        }
        rows.set(row.id, row)
        return row
    }
    return { store, rows, clock, add }
}

const quiet = () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() })
const payload = type({ to: 'string' })

const job = (
    handle: QueueJobDefinition<{ to: string }, string>['handle'],
    extra: Partial<QueueJobDefinition<{ to: string }, string>> = {},
) => defineQueueJob<{ to: string }, string>({ name: 'test.job', payload, handle, ...extra })

const worker = (
    store: QueueStore<string>,
    jobs: QueueWorkerDeps<string>['jobs'],
    extra: Partial<QueueWorkerDeps<string>> = {},
) =>
    createQueueWorker<string>({
        store,
        jobs,
        concurrency: 4,
        pollMs: 10,
        logger: quiet(),
        reporter: { captureException: vi.fn() },
        random: () => 0.5,
        ...extra,
    })

afterEach(() => {
    vi.useRealTimers()
})

describe('createQueueWorker', () => {
    it('refuses two job types of one name and a concurrency below 1', () => {
        const { store } = createMemoryStore()
        const a = job(() => Promise.resolve(undefined))
        expect(() => worker(store, [a, a])).toThrow('Duplicate queue job name "test.job"')
        expect(() => worker(store, [a], { concurrency: 0 })).toThrow(/concurrency/)
    })

    it('runs a due job with its validated payload and marks it done', async () => {
        const memory = createMemoryStore()
        const handle = vi.fn(() => Promise.resolve(undefined))
        const row = memory.add(job(handle), { to: 'x' })
        const summary = await worker(memory.store, [job(handle)]).runOnce()
        expect(summary).toEqual({ reaped: 0, claimed: 1, results: ['done'] })
        expect(handle).toHaveBeenCalledWith(
            { to: 'x' },
            expect.objectContaining({ id: row.id, attempt: 1, maxAttempts: 5 }),
        )
        expect(row.status).toBe('done')
    })

    it('retries a throw with the backoff, then kills the job on its last attempt', async () => {
        const memory = createMemoryStore()
        const failing = job(() => Promise.reject(new Error('smtp down')), { maxAttempts: 3 })
        const row = memory.add(failing, { to: 'x' })
        const w = worker(memory.store, [failing])

        expect((await w.runOnce()).results).toEqual(['retried'])
        expect(row).toMatchObject({ status: 'pending', attempts: 1, runAt: 5_000 })
        expect(row.lastError).toBe('handler_error: smtp down')
        memory.clock.ms = row.runAt
        expect((await w.runOnce()).results).toEqual(['retried'])
        expect(row.runAt).toBe(memory.clock.ms + 10_000)
        memory.clock.ms = row.runAt
        expect((await w.runOnce()).results).toEqual(['dead'])
        expect(row).toMatchObject({ status: 'dead', attempts: 3 })
    })

    it('kills at once on fail without retry, with its code', async () => {
        const memory = createMemoryStore()
        const refusing = job(() =>
            Promise.resolve({
                outcome: 'fail' as const,
                retry: false as const,
                code: 'mail_not_configured' as const,
            }),
        )
        const row = memory.add(refusing, { to: 'x' })
        expect((await worker(memory.store, [refusing]).runOnce()).results).toEqual(['dead'])
        expect(row).toMatchObject({ status: 'dead', attempts: 1, lastError: 'mail_not_configured' })
    })

    it('a sensitive job writes the code alone, never the exception text, and loses its payload', async () => {
        const memory = createMemoryStore()
        const box = createSecretBox([{ id: 'k1', key: Buffer.alloc(32, 1) }])
        const failing = job(
            () => Promise.reject(new QueueJobError('transport_error', 'rejected a@example.com')),
            { sensitive: true, maxAttempts: 2 },
        )
        const logger = quiet()
        const row = memory.add(failing, { to: 'a@example.com' }, box)
        const w = worker(memory.store, [failing], { secretBox: box, logger })
        await w.runOnce()
        expect(row.lastError).toBe('transport_error')
        memory.clock.ms = row.runAt
        await w.runOnce()
        expect(row).toMatchObject({ status: 'dead', lastError: 'transport_error', payload: null })
        expect(JSON.stringify([logger.warn.mock.calls, logger.error.mock.calls])).not.toContain(
            'a@example.com',
        )
    })

    it('a payload key this process does not hold releases the job without spending the attempt', async () => {
        const memory = createMemoryStore()
        const k2 = createSecretBox([{ id: 'k2', key: Buffer.alloc(32, 2) }])
        const handle = vi.fn(() => Promise.resolve(undefined))
        const secret = job(handle, { sensitive: true })
        const row = memory.add(secret, { to: 'a@example.com' }, k2)
        const onlyK1 = createSecretBox([{ id: 'k1', key: Buffer.alloc(32, 1) }])
        const logger = quiet()
        expect(
            (await worker(memory.store, [secret], { secretBox: onlyK1, logger }).runOnce()).results,
        ).toEqual(['released'])
        expect(row).toMatchObject({ status: 'pending', attempts: 0, lastError: 'key_unavailable' })
        expect(row.payload).not.toBeNull()
        expect(handle).not.toHaveBeenCalled()
        memory.clock.ms = row.runAt
        expect((await worker(memory.store, [secret], { secretBox: k2 }).runOnce()).results).toEqual(
            ['done'],
        )
        expect(handle).toHaveBeenCalledTimes(1)
    })

    it('a payload that no longer matches the schema is dead at once (invalid_payload)', async () => {
        const memory = createMemoryStore()
        const handle = vi.fn(() => Promise.resolve(undefined))
        const row = memory.add(job(handle), { to: 'x' })
        row.payload = { to: 42 }
        expect((await worker(memory.store, [job(handle)]).runOnce()).results).toEqual(['dead'])
        expect(row.lastError).toMatch(/^invalid_payload/)
        expect(handle).not.toHaveBeenCalled()
    })

    it('aborts a handler past its timeout and retries with `timeout`', async () => {
        const memory = createMemoryStore()
        let signal: AbortSignal | undefined
        const slow = job(
            (_payload, ctx) => {
                signal = ctx.signal
                return new Promise<undefined>(() => undefined)
            },
            { timeout: '1s' },
        )
        const row = memory.add(slow, { to: 'x' })
        vi.useFakeTimers()
        const run = worker(memory.store, [slow]).runOnce()
        await vi.advanceTimersByTimeAsync(1_000)
        expect((await run).results).toEqual(['retried'])
        expect(signal?.aborted).toBe(true)
        expect(row).toMatchObject({
            status: 'pending',
            lastError: expect.stringMatching(/^timeout/),
        })
    })

    it('discards a late result once the attempt was reaped and taken over', async () => {
        const memory = createMemoryStore()
        let release: () => void = () => undefined
        const gate = new Promise<void>((resolve) => {
            release = resolve
        })
        let calls = 0
        const held = job(async () => {
            calls += 1
            if (calls === 1) await gate
            return undefined
        })
        const row = memory.add(held, { to: 'x' })
        const loggerA = quiet()
        const a = worker(memory.store, [held], { logger: loggerA, marginMs: 0 })
        const runA = a.runOnce()
        await vi.waitFor(() => {
            expect(row.status).toBe('running')
        })
        // A's lock runs out; B reaps and takes the row over and finishes it.
        memory.clock.ms = (row.lockedUntil ?? 0) + 1
        const b = worker(memory.store, [held], { reapDelayMs: 0 })
        const summaryB = await b.runOnce()
        expect(summaryB).toEqual({ reaped: 1, claimed: 1, results: ['done'] })
        release()
        expect((await runA).results).toEqual(['lost'])
        expect(row).toMatchObject({ status: 'done', attempts: 2 })
        expect(loggerA.warn).toHaveBeenCalledWith(
            expect.objectContaining({ transition: 'done' }),
            expect.stringContaining('late result'),
        )
    })

    it('completeIn finishes the job through the given executor; the engine adds nothing', async () => {
        const memory = createMemoryStore()
        const transactional = job(async (_payload, ctx) => {
            expect(await ctx.completeIn('tx-1')).toEqual({ ok: true })
            return undefined
        })
        const row = memory.add(transactional, { to: 'x' })
        const logger = quiet()
        expect((await worker(memory.store, [transactional], { logger }).runOnce()).results).toEqual(
            ['done'],
        )
        expect(memory.store.completedVia).toEqual(['tx-1'])
        expect(row.status).toBe('done')
        expect(logger.warn).not.toHaveBeenCalled()
    })

    it('completeIn on an attempt taken over answers claim_lost and aborts the handler', async () => {
        const memory = createMemoryStore()
        let answer: unknown
        let signal: AbortSignal | undefined
        const transactional = job(async (_payload, ctx) => {
            signal = ctx.signal
            const row = memory.rows.get(ctx.id)
            if (row !== undefined) row.claimToken = 'someone-else'
            answer = await ctx.completeIn('tx-1')
            return undefined
        })
        memory.add(transactional, { to: 'x' })
        expect((await worker(memory.store, [transactional]).runOnce()).results).toEqual(['lost'])
        expect(answer).toEqual({ ok: false, reason: 'claim_lost' })
        expect(signal?.aborted).toBe(true)
        expect(memory.store.completedVia).toEqual([])
    })

    it('fail after a committed completeIn is done, not a late result', async () => {
        const memory = createMemoryStore()
        const transactional = job(async (_payload, ctx) => {
            await ctx.completeIn('tx-1')
            return { outcome: 'fail', retry: false, code: 'invalid_message' }
        })
        const row = memory.add(transactional, { to: 'x' })
        const logger = quiet()
        expect((await worker(memory.store, [transactional], { logger }).runOnce()).results).toEqual(
            ['done'],
        )
        expect(row.status).toBe('done')
        expect(logger.warn).not.toHaveBeenCalled()
    })

    it('a claim that lands after stop({ abort: true }) starts no handler and gives the row back', async () => {
        const memory = createMemoryStore()
        const handle = vi.fn(() => Promise.resolve(undefined))
        const row = memory.add(job(handle), { to: 'x' })
        let land: () => void = () => undefined
        const landed = new Promise<void>((resolve) => {
            land = resolve
        })
        let claiming: () => void = () => undefined
        const inClaim = new Promise<void>((resolve) => {
            claiming = resolve
        })
        const realClaim = memory.store.claim.bind(memory.store)
        vi.spyOn(memory.store, 'claim').mockImplementation(async (options) => {
            claiming()
            await landed
            return realClaim(options)
        })
        const release = vi.spyOn(memory.store, 'release')
        const w = worker(memory.store, [job(handle)])
        w.start()
        await inClaim
        await w.stop({ abort: true })
        land()
        await vi.waitFor(() => {
            expect(release).toHaveBeenCalled()
        })
        expect(handle).not.toHaveBeenCalled()
        expect(row).toMatchObject({ status: 'pending', attempts: 0 })
    })

    it('pause() takes no new job and lets the running one finish', async () => {
        const memory = createMemoryStore()
        let finish: () => void = () => undefined
        const gate = new Promise<void>((resolve) => {
            finish = resolve
        })
        const held = job(async () => {
            await gate
            return undefined
        })
        const first = memory.add(held, { to: 'a' })
        const w = worker(memory.store, [held], { concurrency: 1 })
        w.start()
        await vi.waitFor(() => {
            expect(first.status).toBe('running')
        })
        w.pause()
        const second = memory.add(held, { to: 'b' })
        finish()
        await vi.waitFor(() => {
            expect(first.status).toBe('done')
        })
        await new Promise((resolve) => setTimeout(resolve, 50))
        expect(second).toMatchObject({ status: 'pending', attempts: 0 })
        await w.stop()
    })

    it('a failing reap does not stop the claim of that pass', async () => {
        const memory = createMemoryStore()
        vi.spyOn(memory.store, 'reap').mockRejectedValue(new Error('reap down'))
        const logger = quiet()
        const row = memory.add(
            job(() => Promise.resolve(undefined)),
            { to: 'x' },
        )
        const summary = await worker(memory.store, [job(() => Promise.resolve(undefined))], {
            logger,
        }).runOnce()
        expect(summary.results).toEqual(['done'])
        expect(row.status).toBe('done')
        expect(logger.error).toHaveBeenCalledWith(
            expect.objectContaining({ err: expect.any(Error) }),
            'Queue: the reap failed',
        )
    })

    it('extend moves the lock of the attempt', async () => {
        const memory = createMemoryStore()
        const extending = job(
            async (_payload, ctx) => {
                expect(await ctx.extend(30_000)).toBe(true)
                return undefined
            },
            { timeout: '1m' },
        )
        const row = memory.add(extending, { to: 'x' })
        const extend = vi.spyOn(memory.store, 'extend')
        await worker(memory.store, [extending], { marginMs: 10_000 }).runOnce()
        const lockForMs = extend.mock.calls[0]?.[1].lockForMs ?? 0
        expect(lockForMs).toBeGreaterThan(90_000)
        expect(lockForMs).toBeLessThanOrEqual(100_000)
        expect(row.status).toBe('done')
    })

    it('claims only the names it runs and logs the pending ones it does not know', async () => {
        const memory = createMemoryStore()
        const known = job(() => Promise.resolve(undefined))
        const unknown = defineQueueJob<{ to: string }, string>({
            name: 'other.job',
            payload,
            handle: () => Promise.resolve(undefined),
        })
        const stranger = memory.add(unknown, { to: 'x' })
        const logger = quiet()
        const w = worker(memory.store, [known], { logger })
        expect((await w.runOnce()).claimed).toBe(0)
        expect(stranger.status).toBe('pending')
        w.start()
        await vi.waitFor(() => {
            expect(logger.warn).toHaveBeenCalledWith(
                expect.objectContaining({ pending: 1 }),
                expect.stringContaining('does not run'),
            )
        })
        await w.stop()
    })

    it('stop() lets the job in flight finish and write its state', async () => {
        const memory = createMemoryStore()
        let release: () => void = () => undefined
        const gate = new Promise<void>((resolve) => {
            release = resolve
        })
        const held = job(async () => {
            await gate
            return undefined
        })
        const row = memory.add(held, { to: 'x' })
        const w = worker(memory.store, [held], { stopDrainMs: 5_000 })
        w.start()
        await vi.waitFor(() => {
            expect(row.status).toBe('running')
        })
        const stopped = w.stop()
        release()
        await stopped
        expect(row.status).toBe('done')
    })

    it('stop() past the drain leaves the job running for the reap', async () => {
        const memory = createMemoryStore()
        const stuck = job(() => new Promise<undefined>(() => undefined))
        const row = memory.add(stuck, { to: 'x' })
        const logger = quiet()
        const w = worker(memory.store, [stuck], { stopDrainMs: 20, logger })
        w.start()
        await vi.waitFor(() => {
            expect(row.status).toBe('running')
        })
        await w.stop()
        expect(row.status).toBe('running')
        expect(logger.warn).toHaveBeenCalledWith(
            expect.objectContaining({ running: 1 }),
            expect.stringContaining('reap returns them'),
        )
    })

    it('stop({ abort: true }) does not wait and aborts the handlers', async () => {
        const memory = createMemoryStore()
        let signal: AbortSignal | undefined
        const stuck = job((_payload, ctx) => {
            signal = ctx.signal
            return new Promise<undefined>(() => undefined)
        })
        const row = memory.add(stuck, { to: 'x' })
        const w = worker(memory.store, [stuck], { stopDrainMs: 60_000 })
        w.start()
        await vi.waitFor(() => {
            expect(row.status).toBe('running')
        })
        const started = performance.now()
        await w.stop({ abort: true })
        expect(performance.now() - started).toBeLessThan(1_000)
        expect(signal?.aborted).toBe(true)
        expect(row.status).toBe('running')
    })
})
