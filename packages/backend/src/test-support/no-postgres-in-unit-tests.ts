import pg from 'pg'
import { afterEach, expect } from 'vitest'

// Setup file of the unit run (vitest.config.ts). A unit test never opens a PostgreSQL
// connection: every connect is refused at once, and the test during which one was attempted fails.
// Work a test leaves running against the real database (a fire-and-forget notification, say)
// would otherwise reach the developer's local server, and Drizzle's query log would arrive after
// the file has finished, which Vitest reports as `EnvironmentTeardownError: Closing rpc while
// "onUserConsoleLog" was pending`. PostgreSQL is tested in *.pg.test.ts (vitest.pg.config.ts).

type ConnectCallback = (err: Error) => void

const attempts: string[] = []

const refuseConnect = function (this: pg.Client, callback?: ConnectCallback): Promise<void> | void {
    attempts.push(`${this.host}:${String(this.port)}`)
    const err = new Error(
        'A unit test tried to connect to PostgreSQL: mock the repository (or the service that ' +
            'reaches it), or move the test to a *.pg.test.ts',
    )
    if (typeof callback === 'function') {
        process.nextTick(callback, err)
        return
    }
    return Promise.reject(err)
}

pg.Client.prototype.connect = refuseConnect as typeof pg.Client.prototype.connect

afterEach(() => {
    const leaked = attempts.splice(0)
    expect(leaked, 'PostgreSQL connections attempted by this test').toEqual([])
})
