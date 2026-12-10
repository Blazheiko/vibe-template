import pg from 'pg'
import { afterAll, afterEach, expect } from 'vitest'

// Setup file of the unit run (vitest.config.ts). A unit test never opens a PostgreSQL
// connection: every connect is refused at once, so work a test leaves running (a fire-and-forget
// notification, say) never reaches the developer's local database, and the run fails.
//
// What is guaranteed and what is not:
// - The failure lands on the test that is running when the attempt is seen. Work left behind by
//   one test may attempt its connect during the next one, so the failing test can be the one
//   after the culprit.
// - Attempts within DRAIN_MS after the last test of a file fail the file in `afterAll`, best
//   effort: work that starts later still goes unseen, and the worker may exit first.
// - Drizzle prints its query log before it asks the pool for a connection, so a late statement
//   still logs after its test, and that log can outlive the file (Vitest:
//   `EnvironmentTeardownError: Closing rpc while "onUserConsoleLog" was pending`). The guard only shortens the work that
//   follows the refused connect; mocking the service that reaches the database is the fix.
//   PostgreSQL is tested in *.pg.test.ts.

type ConnectCallback = (err: Error) => void

const HINT =
    'mock the repository (or the service that reaches it), or move the test to a *.pg.test.ts'

/** How long the end of a file waits for late connects: a few timers' worth, not a guarantee. */
const DRAIN_MS = 20
/** The real timer, taken before any test can install fake ones (some files leave them on). */
const realSetTimeout = globalThis.setTimeout

const attempts: string[] = []

const refuseConnect = function (this: pg.Client, callback?: ConnectCallback): Promise<void> | void {
    attempts.push(`${this.host}:${String(this.port)}`)
    const err = new Error(`A unit test tried to connect to PostgreSQL: ${HINT}`)
    if (typeof callback === 'function') {
        process.nextTick(callback, err)
        return
    }
    return Promise.reject(err)
}

pg.Client.prototype.connect = refuseConnect as typeof pg.Client.prototype.connect

afterEach(() => {
    const leaked = attempts.splice(0)
    expect(
        leaked,
        'PostgreSQL connections attempted during this test or after the previous one (work it ' +
            `left running): ${HINT}`,
    ).toEqual([])
})

afterAll(async () => {
    // Background work that is already due, or due within DRAIN_MS, gets to try its connect.
    await new Promise((resolve) => realSetTimeout(resolve, DRAIN_MS))
    const leaked = attempts.splice(0)
    expect(
        leaked,
        `PostgreSQL connections attempted after the last test of this file: ${HINT}`,
    ).toEqual([])
})
