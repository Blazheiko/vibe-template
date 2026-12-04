// feat-341: a console.error the test did not expect fails it. A green run used to hide such
// errors (feat-338: the api-doc store test passed with a TypeError in stderr).
//
// The guard is a plain function, not a vi.spyOn: specs call vi.restoreAllMocks() in their own
// afterEach, and after-hooks run in reverse order of registration, so a spy of this setup file
// would be restored before its afterEach could check it. A spec's own
// vi.spyOn(console, 'error').mockImplementation(...) wraps the guard, so its calls never reach
// it; restoring that spy puts the guard back.
import { format } from 'node:util'
import { afterAll, afterEach, beforeEach } from 'vitest'

const originalConsoleError = console.error
const calls: unknown[][] = []
let allowed = false

function guardedConsoleError(...args: unknown[]): void {
    calls.push(args)
}

/**
 * Lets the current test write to console.error; the calls stay readable through the array it
 * returns. The other way to expect one is vi.spyOn(console, 'error').mockImplementation(...).
 */
export function allowConsoleError(): readonly (readonly unknown[])[] {
    allowed = true
    return calls
}

beforeEach(() => {
    calls.length = 0
    allowed = false
    console.error = guardedConsoleError
})

afterEach(() => {
    const unexpected = allowed ? [] : calls.map((args) => format(...args))
    calls.length = 0
    allowed = false
    if (unexpected.length > 0) {
        throw new Error(
            `Unexpected console.error (${String(unexpected.length)}); expect it with ` +
                `allowConsoleError() or vi.spyOn(console, 'error').mockImplementation(...):\n` +
                unexpected.join('\n'),
        )
    }
})

afterAll(() => {
    console.error = originalConsoleError
})
