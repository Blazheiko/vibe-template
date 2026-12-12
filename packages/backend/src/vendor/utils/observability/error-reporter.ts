// @module-imports
import { sentryModuleErrorReporter } from '#app/modules/sentry/error-reporter.js'

/**
 * Where the backend reports an error beyond its log: the reporters a module adds at the slot
 * (`error-reporters`, the `sentry` module). Without one an error is only logged: the logger, the
 * scheduler, the response validation and the process handlers call this port, never a reporter
 * of their own.
 */

/** What an event carries besides the error. */
export interface ErrorReportContext {
    requestId?: string | undefined
    userId?: string | undefined
    route?: string | undefined
    method?: string | undefined
    tags?: Record<string, string> | undefined
    extra?: Record<string, unknown> | undefined
}

export type ErrorReportLevel = 'fatal' | 'error' | 'warning' | 'log' | 'info' | 'debug'

/** A reporter of a module. Each call is its own: a reporter that throws does not stop the rest. */
export interface ErrorReporter {
    captureException(err: unknown, ctx?: ErrorReportContext): void
    captureMessage(message: string, level?: ErrorReportLevel, ctx?: ErrorReportContext): void
    /** Sends what is queued; resolves false when it did not finish in `timeoutMs`. */
    flush(timeoutMs?: number): Promise<boolean>
}

const REPORTERS: readonly ErrorReporter[] = [
    // @module-slot error-reporters
    sentryModuleErrorReporter,
]

/**
 * The promise of `call`, or `fallback` when it throws at once or rejects: a reporter's failure,
 * synchronous or not, never stops the others.
 */
function settle<T>(call: () => Promise<T>, fallback: T): Promise<T> {
    try {
        return call().catch(() => fallback)
    } catch {
        return Promise.resolve(fallback)
    }
}

/** The port over `reporters` (exported for its tests; the app uses `errorReporter`). */
export function createErrorReporter(reporters: readonly ErrorReporter[]): ErrorReporter {
    const each = (call: (reporter: ErrorReporter) => void): void => {
        for (const reporter of reporters) {
            try {
                call(reporter)
            } catch {
                // A failing reporter never turns a report into a new error of the caller.
            }
        }
    }
    return {
        captureException(err, ctx): void {
            each((reporter) => {
                reporter.captureException(err, ctx)
            })
        },
        captureMessage(message, level = 'error', ctx): void {
            each((reporter) => {
                reporter.captureMessage(message, level, ctx)
            })
        },
        async flush(timeoutMs = 2000): Promise<boolean> {
            const flushed = await Promise.all(
                reporters.map((reporter) => settle(() => reporter.flush(timeoutMs), false)),
            )
            return flushed.every(Boolean)
        },
    }
}

export const errorReporter: ErrorReporter = createErrorReporter(REPORTERS)
