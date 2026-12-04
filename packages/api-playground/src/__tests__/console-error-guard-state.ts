import { format } from 'node:util'

// feat-344: the state of the console.error guard, apart from the Vitest hooks that drive it
// (console-error-guard.ts), so its rules have a test of their own.
//
// A call inside a test (between startTest and endTest) belongs to that test. A call outside any
// test, in a beforeAll, an afterAll or between tests, belongs to the file and is reported by
// endFile: the first test must not swallow a call of beforeAll, and a call of afterAll comes after
// the last test has been checked.
//
// feat-347: a copy of this file lives in packages/frontend and packages/api-playground
// (src/__tests__/); packages/frontend/src/__tests__/console-error-guard-copies.spec.ts keeps them
// identical: change both.

export interface ConsoleErrorGuardState {
    /** Records one console.error call. */
    record(args: unknown[]): void
    /**
     * Allows console.error in the current scope: the running test, or, from a suite-level hook,
     * the file outside its tests. Returns the calls of that scope so far and to come.
     */
    allow(): readonly (readonly unknown[])[]
    startTest(): void
    /** Ends the test; returns its unexpected calls, formatted. */
    endTest(): string[]
    /** Ends the file; returns its unexpected calls made outside tests, formatted. */
    endFile(): string[]
}

export function createConsoleErrorGuardState(): ConsoleErrorGuardState {
    let inTest = false
    let testCalls: unknown[][] = []
    let testAllowed = false
    let fileCalls: unknown[][] = []
    let fileAllowed = false

    const unexpected = (calls: unknown[][], allowed: boolean): string[] =>
        allowed ? [] : calls.map((args) => format(...args))

    return {
        record(args) {
            ;(inTest ? testCalls : fileCalls).push(args)
        },
        allow() {
            if (inTest) {
                testAllowed = true
                return testCalls
            }
            fileAllowed = true
            return fileCalls
        },
        startTest() {
            inTest = true
            testCalls = []
            testAllowed = false
        },
        endTest() {
            inTest = false
            return unexpected(testCalls, testAllowed)
        },
        endFile() {
            const result = unexpected(fileCalls, fileAllowed)
            inTest = false
            fileCalls = []
            fileAllowed = false
            return result
        },
    }
}
