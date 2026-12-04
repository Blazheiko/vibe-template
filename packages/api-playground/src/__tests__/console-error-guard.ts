// feat-341: a console.error the test did not expect fails it. A green run used to hide such
// errors (feat-338: the api-doc store test passed with a TypeError in stderr).
//
// The guard is a plain function, not a vi.spyOn: specs call vi.restoreAllMocks() in their own
// afterEach, and after-hooks run in reverse order of registration, so a spy of this setup file
// would be restored before its afterEach could check it. A spec's own
// vi.spyOn(console, 'error').mockImplementation(...) wraps the guard, so its calls never reach
// it; restoring that spy puts the guard back.
//
// feat-344: the guard is installed when this setup file loads, before any hook of the spec, and
// a call outside a test (beforeAll, afterAll) fails the file in the afterAll below, which runs
// after the spec's own afterAll hooks. The rules live in console-error-guard-state.ts.
import { afterAll, afterEach, beforeEach } from 'vitest'

import { createConsoleErrorGuardState } from './console-error-guard-state'

const originalConsoleError = console.error
const state = createConsoleErrorGuardState()

function guardedConsoleError(...args: unknown[]): void {
    state.record(args)
}

function fail(where: string, calls: string[]): void {
    if (calls.length === 0) return
    throw new Error(
        `Unexpected console.error ${where} (${String(calls.length)}); expect it with ` +
            `allowConsoleError() or vi.spyOn(console, 'error').mockImplementation(...):\n` +
            calls.join('\n'),
    )
}

/**
 * Lets the current test write to console.error; called from a beforeAll or afterAll, it allows
 * the calls of the file outside its tests. The calls stay readable through the array it returns.
 * The other way to expect one is vi.spyOn(console, 'error').mockImplementation(...).
 */
export function allowConsoleError(): readonly (readonly unknown[])[] {
    return state.allow()
}

console.error = guardedConsoleError

beforeEach(() => {
    state.startTest()
})

afterEach(() => {
    fail('in the test', state.endTest())
})

afterAll(() => {
    console.error = originalConsoleError
    fail('outside the tests (beforeAll / afterAll)', state.endFile())
})
