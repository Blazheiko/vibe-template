// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// feat-347: the console.error guard runs in the frontend and in api-playground. Neither package can
// import a module of the other (each tsconfig is a composite project limited to its own src/), and
// a workspace package for three test files is more than they need, so each package keeps a copy.
// This test keeps the copies identical: a change to one fails here until the other matches.

const GUARD_FILES = [
    'console-error-guard.ts',
    'console-error-guard-state.ts',
    'console-error-guard-state.spec.ts',
]

const frontendCopy = (file: string): URL => new URL(`./${file}`, import.meta.url)
const playgroundCopy = (file: string): URL =>
    new URL(`../../../api-playground/src/__tests__/${file}`, import.meta.url)

describe('the console.error guard copies', () => {
    it.each(GUARD_FILES)('%s is the same in the frontend and in api-playground', (file) => {
        expect(readFileSync(frontendCopy(file), 'utf8')).toBe(
            readFileSync(playgroundCopy(file), 'utf8'),
        )
    })
})
