import 'dotenv/config'

import { pool } from '../database/db.js'
import { runQueueRetry } from './queue-retry-cli.js'

// Puts a dead queue job back in the queue:
//
//   pnpm --filter backend queue:retry <id>
//
// Only a job of a plain type: a sensitive job lost its payload when it died, so the action that
// created it is repeated instead (a new password reset request, say).
runQueueRetry(process.argv.slice(2), {
    print: (line) => {
        console.log(line)
    },
    printError: (line) => {
        console.error(line)
    },
})
    .then((code) => {
        process.exitCode = code
    })
    .catch((err: unknown) => {
        console.error(err instanceof Error ? err.message : err)
        process.exitCode = 1
    })
    .finally(async () => {
        await pool.end()
    })
