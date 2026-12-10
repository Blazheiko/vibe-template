import type { ErrorReporter } from '#app/services/observability/error-reporter.js'
import { sentryErrorReporter } from '#app/services/observability/sentry-service.js'

// The entry of the `sentry` module for the `error-reporters` slot of
// app/services/observability/error-reporter.ts: errors and messages go to Sentry when it is on
// (SENTRY_ENABLED and a DSN), and nowhere else when it is off.
export const sentryModuleErrorReporter: ErrorReporter = sentryErrorReporter
