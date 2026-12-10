import type { ErrorReporter } from '@/utils/error-reporter'
import { sentryErrorReporter } from '@/utils/sentry-service'

// The public entry of the `sentry` module in the frontend (modules/sentry/module.json): the
// `error-reporters` slot of utils/error-reporter.ts. The SDK itself is a dynamic import behind
// utils/sentry-service.ts, loaded only when Sentry is on (VITE_SENTRY_ENABLED and a DSN), so the
// cold /login does not carry it.
export const sentryModuleErrorReporter: ErrorReporter = sentryErrorReporter
