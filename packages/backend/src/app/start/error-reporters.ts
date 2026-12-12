import {
    registerErrorReporters,
    type ErrorReporter,
} from '#vendor/utils/observability/error-reporter.js'
// @module-imports
import { sentryModuleErrorReporter } from '#app/modules/sentry/error-reporter.js'

/**
 * The reporters of the backend's error-reporter port (vendor/utils/observability/error-reporter.ts):
 * the ones the modules add at the `error-reporters` slot (the `sentry` module). Importing this file
 * registers them; src/index.ts imports it right after the early instrumentation, before anything
 * can report. Without a reporter an error is only logged.
 */
const REPORTERS: readonly ErrorReporter[] = [
    // @module-slot error-reporters
    sentryModuleErrorReporter,
]

registerErrorReporters(REPORTERS)
