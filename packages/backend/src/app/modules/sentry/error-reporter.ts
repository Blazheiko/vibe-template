import type { ErrorReporter } from '#vendor/utils/observability/error-reporter.js'
import { sentryErrorReporter } from '#app/modules/sentry/sentry-service.js'

// The entry of the `sentry` module for the `error-reporters` slot of app/start/error-reporters.ts
// (the reporters of the port vendor/utils/observability/error-reporter.ts): errors and messages go to Sentry when it is on
// (SENTRY_ENABLED and a DSN), and nowhere else when it is off.
export const sentryModuleErrorReporter: ErrorReporter = sentryErrorReporter
