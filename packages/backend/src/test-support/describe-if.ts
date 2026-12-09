import { describe } from 'vitest'

/**
 * `describe.runIf(ready)` that never calls the factory of a skipped suite.
 *
 * Vitest calls the factory of a skipped `describe` to list its tests, so whatever the factory
 * awaits at its top level runs without `PG_TEST_URL` / `REDIS_TEST_URL` too: `#database/redis.js`
 * opens a connection on import, to wherever `REDIS_HOST` points. A suite whose factory loads modules
 * with `await import(...)` goes through this gate; the skipped suite is registered empty, so the run
 * reports the file as skipped without listing its tests. Data setup belongs in `beforeAll` /
 * `beforeEach` either way (skipped-suites.spec.ts checks both rules).
 *
 * It takes only `(name, factory)`: no options or timeout argument and no `.only`, `.concurrent`,
 * `.each` or other modifiers. A nested suite with its own condition is another `describeIf`.
 */
export const describeIf =
    (ready: boolean) =>
    (name: string, factory: () => void | Promise<void>): void => {
        describe.skipIf(!ready)(name, ready ? factory : () => undefined)
    }
