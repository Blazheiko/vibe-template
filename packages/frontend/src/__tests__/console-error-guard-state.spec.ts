import { describe, expect, it } from 'vitest'

import { createConsoleErrorGuardState } from './console-error-guard-state'

// feat-344: the state behind the console.error guard (console-error-guard.ts). The hooks of the
// setup file only forward to it, so these cases pin what fails a test and what fails a file.

describe('the console.error guard state', () => {
    it('reports a call made inside a test at the end of that test', () => {
        const guard = createConsoleErrorGuardState()
        guard.startTest()
        guard.record(['boom', 42])
        expect(guard.endTest()).toEqual(['boom 42'])
        expect(guard.endFile()).toEqual([])
    })

    it('reports nothing for a test that allowed its calls', () => {
        const guard = createConsoleErrorGuardState()
        guard.startTest()
        const calls = guard.allow()
        guard.record(['expected'])
        expect(calls).toEqual([['expected']])
        expect(guard.endTest()).toEqual([])
    })

    it('does not carry an allowance over to the next test', () => {
        const guard = createConsoleErrorGuardState()
        guard.startTest()
        guard.allow()
        guard.endTest()
        guard.startTest()
        guard.record(['later'])
        expect(guard.endTest()).toEqual(['later'])
    })

    it('reports a call of a beforeAll hook at the end of the file, not hidden by the first test', () => {
        const guard = createConsoleErrorGuardState()
        guard.record(['from beforeAll'])
        guard.startTest()
        expect(guard.endTest()).toEqual([])
        expect(guard.endFile()).toEqual(['from beforeAll'])
    })

    it('reports a call of an afterAll hook, made after the last test ended', () => {
        const guard = createConsoleErrorGuardState()
        guard.startTest()
        guard.endTest()
        guard.record(['from afterAll'])
        expect(guard.endFile()).toEqual(['from afterAll'])
    })

    it('lets a suite-level hook allow its own calls for the file', () => {
        const guard = createConsoleErrorGuardState()
        guard.allow()
        guard.record(['expected in beforeAll'])
        guard.startTest()
        guard.record(['unexpected in a test'])
        expect(guard.endTest()).toEqual(['unexpected in a test'])
        expect(guard.endFile()).toEqual([])
    })

    it('starts the next file clean', () => {
        const guard = createConsoleErrorGuardState()
        guard.allow()
        guard.record(['first file'])
        guard.endFile()
        guard.record(['second file'])
        expect(guard.endFile()).toEqual(['second file'])
    })
})
