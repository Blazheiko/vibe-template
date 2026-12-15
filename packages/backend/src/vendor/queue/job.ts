import type { Type } from '@arktype/type'

import type { Validator } from '#vendor/contracts/validator.js'
import { arkValidator } from '#vendor/validation/adapters/arktype-adapter.js'
import { parseScheduleDuration } from '#vendor/scheduler/schedule.js'

// The contract of a queue job type.
//
// Delivery is at least once: a handler may run again after a crash between its side effect and the
// `done` write, and an old attempt may still be running when a new one took the row over. The
// claim token protects the state of the job row only, never an external effect, so a handler is
// idempotent or documents the possible duplicate. A handler whose result is a change in the
// database finishes the job in the same transaction (`ctx.completeIn(tx)`).

/**
 * What `last_error` holds for a sensitive job, and what its log records name: a code of this list
 * and the job id, never the text of an exception (an SMTP error can repeat an address).
 */
export const QUEUE_ERROR_CODES = [
    'transport_error',
    'mail_not_configured',
    'invalid_message',
    'invalid_payload',
    'timeout',
    'abandoned',
    'handler_error',
    'key_unavailable',
] as const

export type QueueErrorCode = (typeof QUEUE_ERROR_CODES)[number]

export const isQueueErrorCode = (value: unknown): value is QueueErrorCode =>
    typeof value === 'string' && (QUEUE_ERROR_CODES as readonly string[]).includes(value)

/** Thrown by a handler to name the code of a failure that may be retried. */
export class QueueJobError extends Error {
    override readonly name = 'QueueJobError'

    constructor(
        readonly code: QueueErrorCode,
        message: string = code,
        options?: ErrorOptions,
    ) {
        super(message, options)
    }
}

export interface QueueLogger {
    info(obj: object, msg?: string): void
    warn(obj: object, msg?: string): void
    error(obj: object, msg?: string): void
}

/** `completeIn` found the attempt no longer this worker's: the caller's transaction must roll back. */
export type QueueCompletion = { ok: true } | { ok: false; reason: 'claim_lost' }

export interface QueueJobContext<TExecutor> {
    /** The id of the job row (decimal text). */
    id: string
    /** This attempt, 1-based; never above `maxAttempts`. */
    attempt: number
    maxAttempts: number
    /** Aborted on the timeout of the job, on a lost claim and on a shutdown that does not wait. */
    signal: AbortSignal
    logger: QueueLogger
    /**
     * Marks the job `done` through `executor` (the handler's transaction), only while the attempt is
     * still this worker's. `{ ok: false }` → roll the transaction back: the attempt was taken over.
     */
    completeIn(executor: TExecutor): Promise<QueueCompletion>
    /**
     * Gives the attempt `extraMs` more: the timeout moves and the row's lock with it. False when the
     * attempt is no longer this worker's (the signal is then aborted).
     */
    extend(extraMs: number): Promise<boolean>
}

/**
 * What a handler returns. Nothing or `done` → the job is done (`note` is logged, e.g.
 * `skipped_stale`). `fail` with `retry: false` → the job is dead at once with `code`. A throw is a
 * failure that is retried with a backoff until the attempts run out.
 */
export type QueueJobOutcome =
    | undefined
    | { outcome: 'done'; note?: string }
    | { outcome: 'fail'; retry: false; code: QueueErrorCode }

export interface QueueJobDefinition<P, TExecutor> {
    /** Lowercase segments joined by dots (`email.password-reset`); unique in the registry. */
    name: string
    /** The payload's schema: checked by enqueue and again before every handler call. */
    payload: Type<P>
    /** Attempts in all, the first one included (default 5, 1…100). */
    maxAttempts?: number
    /** A duration (`30s`, `2m`) after which the attempt is aborted with `timeout` (default 1m). */
    timeout?: string
    /** The payload is encrypted at rest (AAD = name) and cleared once the job is done or dead. */
    sensitive?: boolean
    /**
     * The dedupe key given to enqueue is derived from personal data: it is stored as its
     * HMAC-SHA-256 with QUEUE_DEDUPE_KEY, never as is.
     */
    dedupeHmac?: boolean
    /** The retry delays: `base` doubled per attempt, capped at `max` (default 5s and 10m). */
    backoff?: { base: string; max: string }
    handle(payload: P, ctx: QueueJobContext<TExecutor>): Promise<QueueJobOutcome>
}

export interface QueueJob<P, TExecutor> {
    readonly name: string
    readonly validator: Validator<P>
    readonly maxAttempts: number
    readonly timeoutMs: number
    readonly sensitive: boolean
    readonly dedupeHmac: boolean
    readonly backoff: { readonly baseMs: number; readonly maxMs: number }
    handle(payload: P, ctx: QueueJobContext<TExecutor>): Promise<QueueJobOutcome>
}

/** Any job of a registry, whatever its payload. */
export type AnyQueueJob<TExecutor> = QueueJob<unknown, TExecutor>

const QUEUE_JOB_NAME_RE = /^[a-z0-9]+(-[a-z0-9]+)*(\.[a-z0-9]+(-[a-z0-9]+)*)*$/
const MAX_NAME_LENGTH = 100
export const DEFAULT_MAX_ATTEMPTS = 5
export const MAX_MAX_ATTEMPTS = 100
const DEFAULT_TIMEOUT = '1m'
const MAX_TIMEOUT_MS = 60 * 60_000
const DEFAULT_BACKOFF = { base: '5s', max: '10m' }

export const isQueueJobName = (name: string): boolean =>
    name.length <= MAX_NAME_LENGTH && QUEUE_JOB_NAME_RE.test(name)

const durationOf = (name: string, what: string, raw: string): number => {
    try {
        return parseScheduleDuration(raw)
    } catch (error: unknown) {
        throw new Error(`Queue job "${name}" ${what}: ${(error as Error).message}`, {
            cause: error,
        })
    }
}

/** Checks the name, the attempts, the timeout and the backoff once, when the module is loaded. */
export function defineQueueJob<P, TExecutor>(
    definition: QueueJobDefinition<P, TExecutor>,
): QueueJob<P, TExecutor> {
    const { name } = definition
    if (!isQueueJobName(name)) {
        throw new Error(
            `Queue job name "${name}" must be lowercase segments joined by dots (email.password-reset)`,
        )
    }
    const maxAttempts = definition.maxAttempts ?? DEFAULT_MAX_ATTEMPTS
    if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > MAX_MAX_ATTEMPTS) {
        throw new Error(
            `Queue job "${name}": maxAttempts must be a whole number from 1 to ${String(MAX_MAX_ATTEMPTS)}`,
        )
    }
    const timeoutMs = durationOf(name, 'timeout', definition.timeout ?? DEFAULT_TIMEOUT)
    if (timeoutMs > MAX_TIMEOUT_MS) {
        throw new Error(`Queue job "${name}": timeout must be at most 1h`)
    }
    const backoff = definition.backoff ?? DEFAULT_BACKOFF
    const baseMs = durationOf(name, 'backoff.base', backoff.base)
    const maxMs = durationOf(name, 'backoff.max', backoff.max)
    if (maxMs < baseMs) {
        throw new Error(`Queue job "${name}": backoff.max must not be below backoff.base`)
    }
    const handle = definition.handle.bind(definition)
    return Object.freeze({
        name,
        validator: arkValidator(definition.payload),
        maxAttempts,
        timeoutMs,
        sensitive: definition.sensitive ?? false,
        dedupeHmac: definition.dedupeHmac ?? false,
        backoff: Object.freeze({ baseMs, maxMs }),
        handle,
    })
}

/** The registry checked as a whole: one job per name. */
export function assertUniqueQueueJobNames(jobs: readonly { name: string }[]): void {
    const names = new Set<string>()
    for (const job of jobs) {
        if (names.has(job.name)) throw new Error(`Duplicate queue job name "${job.name}"`)
        names.add(job.name)
    }
}
