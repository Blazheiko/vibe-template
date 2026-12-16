import { vi } from 'vitest'

import type { QueueJobContext, QueueJobOutcome } from '#vendor/queue/job.js'

// A stand-in for app/queue/queue-service.js in unit specs: `enqueue` records the job and runs its
// handler at once, as one successful attempt, so a spec sees the mail its service enqueued
// (through the mocked emailService) without a database. A handler's throw is recorded, never
// rethrown: in the application a mail that fails does not fail the request that enqueued it.
//
//     vi.mock('#app/queue/queue-service.js', async () =>
//         (await import('<path>/test-support/inline-queue.js')).inlineQueueModule(),
//     )

export interface InlineQueueRun {
    name: string
    payload: unknown
    options: { tx?: unknown; dedupeKey?: string } | undefined
    outcome: QueueJobOutcome | { outcome: 'threw'; error: unknown }
}

/**
 * What the inline queue ran, in order; cleared by `resetInlineQueue`. Kept on globalThis, so a
 * spec that resets its modules (vi.resetModules) still reads the runs of the module it loads anew.
 */
const holder = globalThis as { __inlineQueueRuns?: InlineQueueRun[] }
holder.__inlineQueueRuns ??= []
export const inlineQueueRuns: InlineQueueRun[] = holder.__inlineQueueRuns

export function resetInlineQueue(): void {
    inlineQueueRuns.length = 0
    pending.length = 0
}

interface RunnableJob {
    name: string
    handle(payload: unknown, ctx: QueueJobContext<unknown>): Promise<QueueJobOutcome>
}

const context = (): QueueJobContext<unknown> => ({
    id: '1',
    attempt: 1,
    maxAttempts: 1,
    signal: new AbortController().signal,
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    completeIn: () => Promise.resolve({ ok: true }),
    extend: () => Promise.resolve(true),
})

const pending: (() => Promise<void>)[] = []

const runJob = async (job: RunnableJob, run: InlineQueueRun): Promise<void> => {
    try {
        run.outcome = await job.handle(run.payload, context())
    } catch (error: unknown) {
        run.outcome = { outcome: 'threw', error }
    }
}

/**
 * Runs the jobs a deferred inline queue holds, those they enqueue included. A PG test calls it
 * after the service call: the jobs then see what the service committed, as a worker would.
 */
export async function drainInlineQueue(): Promise<void> {
    for (let next = pending.shift(); next !== undefined; next = pending.shift()) await next()
}

/**
 * `defer`: hold the jobs until `drainInlineQueue()` instead of running them inside `enqueue`
 * (inside the caller's transaction, where a job reading the database would not see its rows).
 */
export function inlineQueueModule(options: { defer?: boolean } = {}): Record<string, unknown> {
    return {
        enqueue: vi.fn(
            async (
                job: RunnableJob,
                payload: unknown,
                enqueueOptions?: { tx?: unknown; dedupeKey?: string },
            ) => {
                const run: InlineQueueRun = {
                    name: job.name,
                    payload,
                    options: enqueueOptions,
                    outcome: undefined,
                }
                inlineQueueRuns.push(run)
                if (options.defer === true) pending.push(() => runJob(job, run))
                else await runJob(job, run)
                return { enqueued: true, id: BigInt(inlineQueueRuns.length) }
            },
        ),
        retryDeadJob: vi.fn(),
    }
}
