// feat-291: what sentry-service.ts takes from the SDK, named, so that its chunk keeps only
// these. The service used the whole module namespace, and the chunk carried everything
// @sentry/vue exports, Session Replay with rrweb among it, even with Replay off.
export {
    addEventProcessor,
    browserTracingIntegration,
    captureException,
    captureMessage,
    flush,
    init,
    setUser,
    withScope,
} from '@sentry/vue'
