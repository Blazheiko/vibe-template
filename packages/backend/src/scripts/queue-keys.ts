import { resolve } from 'node:path'
import process from 'node:process'

import { runQueueKeys } from './queue-keys-run.js'

// Generates, rotates or checks the queue keys. Usage:
//   pnpm --filter backend queue:keys                    print new values for the keys not set yet
//   pnpm --filter backend queue:keys --write            save them to packages/backend/.env
//   pnpm --filter backend queue:keys --rotate           print QUEUE_PAYLOAD_KEYS with a new key first
//   pnpm --filter backend queue:keys --rotate --write   rotate it in packages/backend/.env
//   pnpm --filter backend queue:keys --check            validate both values
//
// QUEUE_PAYLOAD_KEYS seals the payloads of sensitive jobs: keep every old key while a job sealed
// with it may still be pending. QUEUE_DEDUPE_KEY is never rotated by this tool: change it only
// while no job is pending or running. The built image runs `node dist/scripts/queue-keys.js`
// (print or --check only).

const run = runQueueKeys({
    args: process.argv.slice(2),
    shell: process.env,
    envPath: resolve(process.cwd(), '.env'),
})
for (const line of run.out) console.log(line)
for (const line of run.err) console.error(line)
process.exit(run.code)
