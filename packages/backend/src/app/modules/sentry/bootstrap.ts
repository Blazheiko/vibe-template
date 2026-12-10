import 'dotenv/config'

import { sentryService } from '#app/services/observability/sentry-service.js'

// The entry of the `sentry` module for the `bootstrap` slot: the first import of src/index.ts,
// so the SDK is initialised (and instruments what it instruments) before the rest of the server
// is loaded. Off without SENTRY_ENABLED and a DSN.
sentryService.init()
