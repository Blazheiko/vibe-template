// feat-291: Session Replay in a chunk of its own; sentry-service.ts loads it only when a replay
// sample rate is above zero.
export { replayIntegration } from '@sentry/vue'
