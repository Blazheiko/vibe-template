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
//
// feat-347: the same guard runs in packages/frontend and packages/api-playground. The two copies
// of this file and of console-error-guard-state.ts (src/__tests__/ in each package) are kept
// identical by packages/frontend/src/__tests__/console-error-guard-copies.spec.ts: change both.
//
// Vitest gives the test its own console; jsdom writes its own errors ("Not implemented:
// navigation to another Document") to the console of Node (node:console), which a spy on
// `console` does not reach. The guard replaces error on both, so such a call fails the test too;
// only allowConsoleError() expects it.
import nodeConsole from 'node:console'
import { afterAll, afterEach, beforeEach } from 'vitest'

import { createConsoleErrorGuardState } from './console-error-guard-state'

const consoles = nodeConsole === console ? [console] : [console, nodeConsole]
const originals = consoles.map((target) => ({ target, error: target.error }))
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

for (const target of consoles) target.error = guardedConsoleError

beforeEach(() => {
    state.startTest()
})

afterEach(() => {
    fail('in the test', state.endTest())
})

afterAll(() => {
    for (const { target, error } of originals) target.error = error
    fail('outside the tests (beforeAll / afterAll)', state.endFile())
})
