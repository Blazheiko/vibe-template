// Setup file of every Vitest run (unit, PG, Redis). An error answer whose `reason` is outside
// the catalog (shared/errors/reasons.ts) throws at the transport exit, so the test that
// produced it fails. A test of the runtime behaviour opts out with
// `withErrorReasonMode('normal', ...)`.
//
// The mode is written to the global slot the guard reads
// (vendor/utils/errors/error-reason-guard.ts) instead of importing the guard: that import
// would load the logger and the config before a test file sets its environment.
const MODE_KEY = Symbol.for('vibe-template.errorReasonMode')
;(globalThis as { [MODE_KEY]?: 'normal' | 'strict' })[MODE_KEY] = 'strict'
