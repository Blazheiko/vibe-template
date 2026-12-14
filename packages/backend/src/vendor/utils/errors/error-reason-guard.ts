import { isErrorReason } from 'shared/errors'
import logger from '#vendor/utils/logger.js'

/**
 * What an error answer with a `reason` outside the catalog (shared/errors/reasons.ts) does at
 * the transport exit:
 * - `normal`: the answer leaves with its status and `code`, without `reason`, and one `error`
 *   record names the route and the code;
 * - `strict`: `guardErrorReason` throws `UnknownErrorReasonError`, naming the route and the code,
 *   and records it (`takeErrorReasonViolations`). The exits catch it through
 *   `guardErrorReasonAtExit`: the request still ends, with a 500 / `internal_error` and the
 *   exception in the log. The test setup turns `strict` on for every suite and fails a test that
 *   leaves a recorded violation behind.
 */
export type ErrorReasonMode = 'normal' | 'strict'

// Kept on globalThis, not in a module variable: a test that resets its modules imports a
// fresh copy of this file, and the mode set by the test setup must hold there too.
const MODE_KEY: unique symbol = Symbol.for('vibe-template.errorReasonMode')
// The strict violations not yet taken, read by the test setup (strict-error-reasons.ts).
const VIOLATIONS_KEY: unique symbol = Symbol.for('vibe-template.errorReasonViolations')
const modeHolder = globalThis as {
    [MODE_KEY]?: ErrorReasonMode
    [VIOLATIONS_KEY]?: string[]
}

export const getErrorReasonMode = (): ErrorReasonMode => modeHolder[MODE_KEY] ?? 'normal'

export const setErrorReasonMode = (next: ErrorReasonMode): void => {
    modeHolder[MODE_KEY] = next
}

/** Runs `fn` under `next` and restores the previous mode, whether `fn` settles or throws. */
export async function withErrorReasonMode<T>(
    next: ErrorReasonMode,
    fn: () => T | Promise<T>,
): Promise<T> {
    const previous = getErrorReasonMode()
    setErrorReasonMode(next)
    try {
        return await fn()
    } finally {
        setErrorReasonMode(previous)
    }
}

/** Where the answer leaves the server: the route (HTTP path or WS event) and the transport. */
export interface ErrorReasonExit {
    route: string | undefined
    transport: 'http' | 'ws'
}

/** Longest part of an unknown reason that goes into the log record. */
const LOGGED_REASON_LENGTH = 100

export class UnknownErrorReasonError extends Error {
    readonly route: string | undefined
    readonly code: unknown

    constructor(exit: ErrorReasonExit, code: unknown) {
        super(
            `Unknown error reason on ${exit.transport} route ${exit.route ?? '(none)'} with code ${String(code)}`,
        )
        this.name = 'UnknownErrorReasonError'
        this.route = exit.route
        this.code = code
    }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value) && !Buffer.isBuffer(value)

/**
 * The one check of `reason` on an error body (`{ code, message, reason? }`, with or without
 * `status: 'error'`) right before it leaves the server. A body without `reason`, or with a
 * catalog value, is returned as it is (the same object). An unknown one (any other string,
 * or a non-string) is handled by the mode: a copy without `reason` in `normal`, a throw in
 * `strict`. Anything that is not an object is returned untouched.
 */
export function guardErrorReason<T>(payload: T, exit: ErrorReasonExit): T {
    if (!isRecord(payload) || !('reason' in payload)) return payload
    const { reason, ...rest } = payload
    if (reason === undefined || isErrorReason(reason)) return payload
    const code = payload['code']
    if (getErrorReasonMode() === 'strict') {
        const error = new UnknownErrorReasonError(exit, code)
        modeHolder[VIOLATIONS_KEY] = [...(modeHolder[VIOLATIONS_KEY] ?? []), error.message]
        throw error
    }
    logger.error(
        {
            route: exit.route,
            transport: exit.transport,
            code,
            reason:
                typeof reason === 'string'
                    ? reason.slice(0, LOGGED_REASON_LENGTH)
                    : `<${typeof reason}>`,
        },
        'Error reason outside the catalog removed from the response',
    )
    return rest as T
}

/** True for a payload that is an error body: an object with `status: 'error'`. */
export const isErrorBody = (payload: unknown): boolean =>
    isRecord(payload) && payload['status'] === 'error'

/** The strict violations recorded since the last call, emptied by the call. */
export const takeErrorReasonViolations = (): string[] => {
    const taken = modeHolder[VIOLATIONS_KEY] ?? []
    modeHolder[VIOLATIONS_KEY] = []
    return taken
}

/**
 * `guardErrorReason` for a transport exit, which must answer whatever happens: a strict
 * violation is logged with the exception (route and code in its message) and the answer
 * becomes `replacement()` (the exit's 500 / `internal_error`). Never throws for an unknown reason.
 */
export function guardErrorReasonAtExit<T, R>(
    payload: T,
    exit: ErrorReasonExit,
    replacement: () => R,
): T | R {
    try {
        return guardErrorReason(payload, exit)
    } catch (err: unknown) {
        if (!(err instanceof UnknownErrorReasonError)) throw err
        logger.error(
            { err, route: exit.route, transport: exit.transport, code: err.code },
            'Error reason outside the catalog (strict mode)',
        )
        return replacement()
    }
}
