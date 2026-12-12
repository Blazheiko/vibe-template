import { isErrorReason } from 'shared/errors'
import logger from '#vendor/utils/logger.js'

/**
 * What an error answer with a `reason` outside the catalog (shared/errors/reasons.ts) does at
 * the transport exit:
 * - `normal`: the answer leaves with its status and `code`, without `reason`, and one `error`
 *   record names the route and the code;
 * - `strict`: `UnknownErrorReasonError` is thrown, naming the route and the code. The test
 *   setup turns it on for every suite, so an unknown reason fails the test that produced it.
 */
export type ErrorReasonMode = 'normal' | 'strict'

// Kept on globalThis, not in a module variable: a test that resets its modules imports a
// fresh copy of this file, and the mode set by the test setup must hold there too.
const MODE_KEY = Symbol.for('vibe-template.errorReasonMode')
const modeHolder = globalThis as { [MODE_KEY]?: ErrorReasonMode }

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
    if (getErrorReasonMode() === 'strict') throw new UnknownErrorReasonError(exit, code)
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
