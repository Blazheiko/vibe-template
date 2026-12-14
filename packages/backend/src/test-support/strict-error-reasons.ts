import { afterEach } from 'vitest'

// Setup file of every Vitest run (unit, PG, Redis). An error answer whose `reason` is outside
// the catalog (shared/errors/reasons.ts) is a strict violation: the guard throws, the transport
// exit answers 500 / internal_error, and the test that produced it fails here, whatever it
// asserted about the answer. A test of the runtime behaviour opts out with
// `withErrorReasonMode('normal', ...)`; a test of strict mode itself takes its violations with
// `takeErrorReasonViolations()`.
//
// The slots the guard reads (vendor/utils/errors/error-reason-guard.ts) are written here directly
// instead of importing the guard: that import would load the logger and the config before a test
// file sets its environment.
const MODE_KEY: unique symbol = Symbol.for('vibe-template.errorReasonMode')
const VIOLATIONS_KEY: unique symbol = Symbol.for('vibe-template.errorReasonViolations')
const slots = globalThis as { [MODE_KEY]?: 'normal' | 'strict'; [VIOLATIONS_KEY]?: string[] }

slots[MODE_KEY] = 'strict'

afterEach(() => {
    const violations = slots[VIOLATIONS_KEY] ?? []
    slots[VIOLATIONS_KEY] = []
    if (violations.length > 0) {
        throw new Error(`Error reason outside the catalog:\n${violations.join('\n')}`)
    }
})
