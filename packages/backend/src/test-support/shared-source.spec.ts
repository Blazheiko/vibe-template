import { describe, expect, it } from 'vitest'

// Vitest reads `shared` from its src/ (the `shared-source` condition in vitest.config.ts), as
// `pnpm dev` does: a change there reaches the tests without `pnpm build:shared`. The build and
// Docker read its dist/.
describe('shared in the backend tests', () => {
    it('resolves to the source of the package, not to its dist/', () => {
        expect(import.meta.resolve('shared/limits')).toMatch(
            /\/packages\/shared\/src\/limits\/index\.ts$/,
        )
    })
})
