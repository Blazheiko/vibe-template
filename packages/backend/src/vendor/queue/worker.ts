import { setTimeout as sleepFor } from 'node:timers/promises'

import logger from '#vendor/utils/logger.js'
import type { SecretBox } from '#vendor/utils/crypto/secret-box.js'
import { toSafeError } from '#vendor/utils/errors/scrub-error.js'
import {
    errorReporter,
    type ErrorReportContext,
} from '#vendor/utils/observability/error-reporter.js'

import { retryDelayMs } from './backoff.js'
import {
    assertUniqueQueueJobNames,
    isQueueErrorCode,
    QueueJobError,
    type AnyQueueJob,
    type QueueCompletion,
    type QueueErrorCode,
    type QueueJobContext,
    type QueueJobOutcome,
    type QueueLogger,
} from './job.js'
import { openPayload } from './payload.js'
import type { AttemptRef, ClaimedJob, QueueStore } from './store.js'

// The queue worker of one process. Every pass it reaps the attempts whose lock ran out, then claims
// as many due jobs as it has free slots and runs each under its own timeout. A job is finished by a
// transition that names its attempt (store.ts): a late result changes nothing and is logged once.
//
// stop(): no new claims; the jobs in flight get `stopDrainMs` to finish and write their state;
// whatever is still running then is left `running` and returns through the reap once its lock runs
// out. stop({ abort: true }) (an uncaught exception) does not wait at all.

/** Time between the handler's timeout and the end of the row's lock: the result write fits in it. */
export const QUEUE_FINALIZE_MARGIN_MS = 10_000
export const DEFAULT_REAP_DELAY_MS = 1_000
export const DEFAULT_STOP_DRAIN_MS = 5_000
const DEFAULT_REAP_BATCH = 100
const MAX_ERROR_LENGTH = 1_000

export class QueueTimeoutError extends Error {
    override readonly name = 'QueueTimeoutError'

    constructor(timeoutMs: number) {
        super(`The queue job ran past its timeout of ${String(timeoutMs)} ms`)
    }
}

export class QueueClaimLostError extends Error {
    override readonly name = 'QueueClaimLostError'

    constructor() {
        super('The attempt of the queue job was taken over')
    }
}

export class QueueStoppedError extends Error {
    override readonly name = 'QueueStoppedError'

    constructor() {
        super('The queue worker is stopping')
    }
}

export interface QueueWorkerDeps<TExecutor> {
    store: QueueStore<TExecutor>
    jobs: readonly AnyQueueJob<TExecutor>[]
    /** QUEUE_CONCURRENCY: jobs run at once by this process. */
    concurrency: number
    /** QUEUE_POLL_MS: the wait between passes that found no job. */
    pollMs: number
    /** Opens the payloads of sensitive jobs; null when no key is configured. */
    secretBox?: SecretBox | null
    logger?: QueueLogger
    reporter?: { captureException(err: unknown, ctx?: ErrorReportContext): void }
    random?: () => number
    reapBatch?: number
    reapDelayMs?: number
    marginMs?: number
    stopDrainMs?: number
    sleep?: (ms: number, signal: AbortSignal) => Promise<void>
}

export type QueueAttemptResult = 'done' | 'retried' | 'released' | 'dead' | 'lost' | 'left'

export interface QueueRunSummary {
    reaped: number
    claimed: number
    results: QueueAttemptResult[]
}

export interface QueueWorker {
    /** Starts the loop; logs the pending jobs of names this process does not know. */
    start(): void
    /** No new claims from now on; the jobs in flight go on (the first step of a shutdown). */
    pause(): void
    /** No new claims, the jobs in flight finish within the drain; `abort` does not wait for them. */
    stop(options?: { abort?: boolean }): Promise<void>
    /** One pass (reap, claim up to `concurrency`, run them) awaited to its end: tests and tools. */
    runOnce(): Promise<QueueRunSummary>
}

const defaultSleep = (ms: number, signal: AbortSignal): Promise<void> =>
    sleepFor(ms, undefined, { signal, ref: false })

const truncate = (text: string): string =>
    text.length > MAX_ERROR_LENGTH ? `${text.slice(0, MAX_ERROR_LENGTH - 1)}…` : text

/** The closed code of a failure: the code a handler named, `timeout`, or `handler_error`. */
const codeOf = (err: unknown, signal: AbortSignal): QueueErrorCode => {
    if (signal.reason instanceof QueueTimeoutError) return 'timeout'
    if (err instanceof QueueJobError) return err.code
    const named = (err as { code?: unknown } | null)?.code
    return isQueueErrorCode(named) ? named : 'handler_error'
}

/** Resolves with the work, or throws the signal's reason as soon as it is aborted. */
const raceAbort = async <T>(work: Promise<T>, signal: AbortSignal): Promise<T> => {
    let onAbort: (() => void) | undefined
    const aborted = new Promise<never>((_resolve, reject) => {
        onAbort = (): void => {
            reject(signal.reason as Error)
        }
        if (signal.aborted) onAbort()
        else signal.addEventListener('abort', onAbort)
    })
    try {
        return await Promise.race([work, aborted])
    } finally {
        if (onAbort !== undefined) signal.removeEventListener('abort', onAbort)
    }
}

export function createQueueWorker<TExecutor>(deps: QueueWorkerDeps<TExecutor>): QueueWorker {
    assertUniqueQueueJobNames(deps.jobs)
    if (!Number.isInteger(deps.concurrency) || deps.concurrency < 1) {
        throw new Error('Queue worker: concurrency must be a whole number of at least 1')
    }
    const byName = new Map(deps.jobs.map((job) => [job.name, job]))
    const names = [...byName.keys()]
    const store = deps.store
    const log: QueueLogger = deps.logger ?? logger
    const reporter = deps.reporter ?? errorReporter
    const random = deps.random ?? Math.random
    const reapBatch = deps.reapBatch ?? DEFAULT_REAP_BATCH
    const reapDelayMs = deps.reapDelayMs ?? DEFAULT_REAP_DELAY_MS
    const marginMs = deps.marginMs ?? QUEUE_FINALIZE_MARGIN_MS
    const stopDrainMs = deps.stopDrainMs ?? DEFAULT_STOP_DRAIN_MS
    const sleep = deps.sleep ?? defaultSleep
    const box = deps.secretBox ?? null

    const stopController = new AbortController()
    // The attempts in flight: what stop() waits for, and the signals an abort reaches.
    const active = new Map<Promise<QueueAttemptResult>, AbortController>()
    let started = false
    let paused = false
    /** Paused or stopping: no claim, and a claim that lands now does not start its handler. */
    const closed = (): boolean => paused || stopController.signal.aborted
    let loop: Promise<void> | null = null
    let stopping: Promise<void> | null = null

    const lateResult = (job: ClaimedJob, transition: string): void => {
        log.warn(
            { jobId: job.id, job: job.name, attempt: job.attempts, transition },
            'Queue: late result of an attempt that was taken over; discarded',
        )
    }

    /** The text `last_error` keeps: the code alone for a sensitive job, the scrubbed message otherwise. */
    const errorText = (sensitive: boolean, code: QueueErrorCode, err: unknown): string => {
        if (sensitive || err === undefined) return code
        const safe: unknown = toSafeError(err)
        const message = safe instanceof Error ? safe.message : typeof safe === 'string' ? safe : ''
        return truncate(message === '' || message === code ? code : `${code}: ${message}`)
    }

    const runAttempt = async (
        claimed: ClaimedJob,
        deadline: AbortController,
    ): Promise<QueueAttemptResult> => {
        const job = byName.get(claimed.name)
        const attempt: AttemptRef = { id: claimed.id, claimToken: claimed.claimToken }
        const fields = { jobId: claimed.id, job: claimed.name, attempt: claimed.attempts }
        // A row of a name this process does not run is never claimed (claim filters by name).
        if (job === undefined) return 'left'
        const sensitive = job.sensitive

        let dueAt = Date.now() + claimed.timeoutMs
        let timer: NodeJS.Timeout | undefined
        const arm = (): void => {
            clearTimeout(timer)
            timer = setTimeout(
                () => {
                    deadline.abort(new QueueTimeoutError(claimed.timeoutMs))
                },
                Math.max(0, dueAt - Date.now()),
            )
            timer.unref()
        }
        arm()

        // The handler's signal: the deadline (timeout, shutdown) or a lost claim. Only the deadline
        // stops the wait for the handler; after a lost claim it is still awaited, up to the deadline.
        const claim = new AbortController()
        const signal = AbortSignal.any([deadline.signal, claim.signal])
        // Written by the context's callbacks while the handler runs.
        const attemptState = { completedIn: false, claimLost: false }
        const ctx: QueueJobContext<TExecutor> = {
            id: claimed.id,
            attempt: claimed.attempts,
            maxAttempts: claimed.maxAttempts,
            signal,
            logger: log,
            async completeIn(executor): Promise<QueueCompletion> {
                const changed = await store.complete(attempt, executor)
                if (changed) {
                    attemptState.completedIn = true
                    return { ok: true }
                }
                attemptState.claimLost = true
                claim.abort(new QueueClaimLostError())
                return { ok: false, reason: 'claim_lost' }
            },
            async extend(extraMs): Promise<boolean> {
                if (signal.aborted) return false
                dueAt += Math.max(0, extraMs)
                const extended = await store.extend(attempt, {
                    lockForMs: Math.max(0, dueAt - Date.now()) + marginMs,
                })
                if (!extended) {
                    attemptState.claimLost = true
                    claim.abort(new QueueClaimLostError())
                    return false
                }
                arm()
                return true
            },
        }

        let outcome: QueueJobOutcome
        let failed = false
        let err: unknown
        try {
            const payload = openPayload(job, claimed, box)
            outcome = await raceAbort(job.handle(payload, ctx), deadline.signal)
        } catch (error: unknown) {
            failed = true
            err = error
        } finally {
            clearTimeout(timer)
        }

        const reason: unknown = deadline.signal.reason
        if (reason instanceof QueueStoppedError) {
            log.info(fields, 'Queue: attempt left to the reap by a shutdown')
            return 'left'
        }
        if (attemptState.claimLost) {
            lateResult(claimed, 'any')
            return 'lost'
        }

        if (!failed) {
            if (outcome?.outcome === 'fail') {
                const killed = await store.kill(attempt, { error: outcome.code })
                // completeIn committed `done` before the handler answered: the job is done.
                if (!killed && attemptState.completedIn) return 'done'
                if (!killed) {
                    lateResult(claimed, 'dead')
                    return 'lost'
                }
                log.warn({ ...fields, code: outcome.code }, 'Queue: job dead (no retry)')
                return 'dead'
            }
            const done = await store.complete(attempt)
            // completeIn already wrote `done` in the handler's transaction: 0 rows is expected.
            if (!done && !attemptState.completedIn) {
                lateResult(claimed, 'done')
                return 'lost'
            }
            log.info(
                { ...fields, ...(outcome?.note === undefined ? {} : { note: outcome.note }) },
                'Queue: job done',
            )
            return 'done'
        }

        const code = codeOf(err, deadline.signal)
        const error = errorText(sensitive, code, err)
        const logged = sensitive ? { ...fields, code } : { ...fields, code, err }
        // The payload key is not held here (a rotation half deployed): the row goes back without
        // spending the attempt, for a process that holds the key or for this one once it does.
        if (code === 'key_unavailable') {
            const delayMs = retryDelayMs(1, job.backoff, random)
            const released = await store.release(attempt, { delayMs, error: code })
            if (!released) {
                lateResult(claimed, 'release')
                return 'lost'
            }
            log.warn(
                { ...fields, code, keyId: claimed.payloadKeyId, delayMs },
                'Queue: payload key not configured in this process; job released',
            )
            return 'released'
        }
        // The invalid payload of this row stays invalid: no retry.
        if (code === 'invalid_payload' || claimed.attempts >= claimed.maxAttempts) {
            const killed = await store.kill(attempt, { error })
            // completeIn committed `done` before the handler failed: the job is done.
            if (!killed && attemptState.completedIn) return 'done'
            if (!killed) {
                lateResult(claimed, 'dead')
                return 'lost'
            }
            log.error({ ...logged, sentrySkip: true }, 'Queue: job dead')
            reporter.captureException(
                sensitive ? new Error(`Queue job ${claimed.name} dead: ${code}`) : err,
                { tags: { queueJob: claimed.name, code }, extra: { jobId: claimed.id } },
            )
            return 'dead'
        }
        const delayMs = retryDelayMs(claimed.attempts, job.backoff, random)
        const retried = await store.retry(attempt, { delayMs, error })
        if (!retried && attemptState.completedIn) return 'done'
        if (!retried) {
            lateResult(claimed, 'retry')
            return 'lost'
        }
        log.warn({ ...logged, delayMs }, 'Queue: attempt failed; retry scheduled')
        return 'retried'
    }

    /** A claim that landed after pause() or stop(): back to pending, the attempt not counted. */
    const giveBack = async (claimed: ClaimedJob): Promise<QueueAttemptResult> => {
        const released = await store.release(
            { id: claimed.id, claimToken: claimed.claimToken },
            { delayMs: 0, error: 'abandoned' },
        )
        return released ? 'released' : 'lost'
    }

    /** Starts the attempt and tracks it; the promise never rejects. */
    const launch = (claimed: ClaimedJob): Promise<QueueAttemptResult> => {
        const deadline = new AbortController()
        const work = closed() ? giveBack(claimed) : runAttempt(claimed, deadline)
        const run = work.catch((error: unknown): QueueAttemptResult => {
            // A store write failed: the row stays `running` and returns through the reap.
            log.error(
                { jobId: claimed.id, job: claimed.name, err: error },
                'Queue: the result of an attempt could not be written; the reap returns the job',
            )
            return 'left'
        })
        active.set(run, deadline)
        void run.finally(() => active.delete(run))
        return run
    }

    const pass = async (
        limit: number,
    ): Promise<{ reaped: number; runs: Promise<QueueAttemptResult>[] }> => {
        let reaped = 0
        try {
            reaped = await store.reap({ limit: reapBatch, reapDelayMs })
            if (reaped > 0) log.warn({ reaped }, 'Queue: attempts past their lock returned')
        } catch (err: unknown) {
            // The claim goes on: a reap that failed returns those rows on a later pass.
            log.error({ err }, 'Queue: the reap failed')
        }
        if (limit <= 0 || names.length === 0 || closed()) {
            return { reaped, runs: [] }
        }
        const claimed = await store.claim({ names, limit, marginMs })
        return { reaped, runs: claimed.map(launch) }
    }

    const waitForSlot = async (): Promise<void> => {
        await Promise.race([...active.keys(), sleep(deps.pollMs, stopController.signal)]).catch(
            () => undefined,
        )
    }

    const runLoop = async (): Promise<void> => {
        while (!stopController.signal.aborted) {
            const free = deps.concurrency - active.size
            if (free <= 0) {
                await waitForSlot()
                continue
            }
            let claimedAll = false
            try {
                const { runs } = await pass(free)
                claimedAll = runs.length === free
            } catch (err: unknown) {
                log.error({ err }, 'Queue: a pass failed')
            }
            // A full batch: more may be due, so go again once a slot frees.
            if (claimedAll) continue
            await sleep(deps.pollMs, stopController.signal).catch(() => undefined)
        }
    }

    const logUnknownNames = async (): Promise<void> => {
        try {
            const unknown = await store.countPendingOutside(names)
            if (unknown > 0) {
                log.warn(
                    { pending: unknown, registered: names },
                    'Queue: pending jobs of names this process does not run (left in place)',
                )
            }
        } catch (err: unknown) {
            log.warn({ err }, 'Queue: pending jobs of unknown names not counted')
        }
    }

    return {
        start(): void {
            if (started || stopController.signal.aborted) return
            started = true
            log.info(
                { jobs: names, concurrency: deps.concurrency, pollMs: deps.pollMs },
                'Queue: worker started',
            )
            void logUnknownNames()
            loop = runLoop()
        },

        pause(): void {
            if (paused) return
            paused = true
            if (started) log.info({ running: active.size }, 'Queue: worker paused (no new claims)')
        },

        stop(options = {}): Promise<void> {
            stopping ??= (async (): Promise<void> => {
                stopController.abort(new QueueStoppedError())
                const leave = (): void => {
                    for (const controller of active.values()) {
                        controller.abort(new QueueStoppedError())
                    }
                }
                if (options.abort === true) {
                    leave()
                    return
                }
                await loop
                if (active.size > 0) {
                    const drain = new AbortController()
                    const finished = await Promise.race([
                        Promise.all(active.keys()).then(() => true),
                        sleep(stopDrainMs, drain.signal).then(
                            () => false,
                            () => false,
                        ),
                    ])
                    drain.abort()
                    if (!finished) {
                        log.warn(
                            { running: active.size, stopDrainMs },
                            'Queue: jobs still running after the drain; the reap returns them',
                        )
                        leave()
                    }
                }
                if (started) log.info({}, 'Queue: worker stopped')
            })()
            return stopping
        },

        async runOnce(): Promise<QueueRunSummary> {
            const { reaped, runs } = await pass(deps.concurrency - active.size)
            const results = await Promise.all(runs)
            return { reaped, claimed: runs.length, results }
        },
    }
}
