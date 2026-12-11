import type { App } from 'vue'
import type { Router } from 'vue-router'
// @module-imports
import { sentryModuleErrorReporter } from '@/modules/sentry'

/**
 * Where the app reports an error beyond the console: the reporters a module adds at the slot
 * (`error-reporters`, the `sentry` module). Without one nothing is sent and no SDK is loaded.
 * main.ts, the user store and the WebSocket call this port, never a reporter of their own.
 */

/** What an event carries besides the error. */
export interface ErrorReportContext {
    route?: string
    tags?: Record<string, string>
    extra?: Record<string, unknown>
}

export type ErrorReportLevel = 'fatal' | 'error' | 'warning' | 'log' | 'info' | 'debug'

/** A reporter of a module. Each call is its own: a reporter that throws does not stop the rest. */
export interface ErrorReporter {
    /**
     * Started by main.ts before the router is used and the app mounts, so the first navigation
     * and an error of the first mount reach it. Never rejects: a reporter that fails to start
     * turns itself off.
     */
    init(app: App, router: Router): Promise<void>
    captureException(err: unknown, ctx?: ErrorReportContext): void
    captureMessage(message: string, level?: ErrorReportLevel, ctx?: ErrorReportContext): void
    setUser(user: { id: string } | null): void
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
        async init(app, router) {
            await Promise.all(
                reporters.map((reporter) => settle(() => reporter.init(app, router), undefined)),
            )
        },
        captureException(err, ctx) {
            each((reporter) => {
                reporter.captureException(err, ctx)
            })
        },
        captureMessage(message, level = 'info', ctx) {
            each((reporter) => {
                reporter.captureMessage(message, level, ctx)
            })
        },
        setUser(user) {
            each((reporter) => {
                reporter.setUser(user)
            })
        },
    }
}

export const errorReporter: ErrorReporter = createErrorReporter(REPORTERS)
