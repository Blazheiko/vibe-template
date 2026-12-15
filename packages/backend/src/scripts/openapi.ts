import 'dotenv/config'

import { randomBytes } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

// Writes the OpenAPI 3.1 document of the HTTP routes to dist/openapi.json (not committed):
//
//   pnpm --filter backend openapi
//
// Built from the same routes doc as `GET /<prefix>/doc/routes` (documentation/backend/openapi.md).
// The session cookie name follows SESSION_COOKIE_HOST_PREFIX of the environment it runs in.
// Importing the route table opens no connection: the main Redis client is lazy (connectMainRedis
// is never called here), the PG pools connect on their first query, and the script exits when done.
// The document reads no secret, but the session module refuses to load without APP_KEY: in a
// checkout without one (CI, a fresh clone) a random key for this process only stands in.
if ((process.env['APP_KEY'] ?? '').length < 32) {
    process.env['APP_KEY'] = randomBytes(32).toString('hex')
}
const { appOpenApiDocument } = await import('../app/http/openapi-document.js')

const target = path.resolve(import.meta.dirname, '../../dist/openapi.json')
mkdirSync(path.dirname(target), { recursive: true })
const document = appOpenApiDocument()
writeFileSync(target, `${JSON.stringify(document, null, 2)}\n`)
process.stdout.write(
    `OpenAPI ${document.openapi}: ${String(Object.keys(document.paths).length)} paths -> ${target}\n`,
)
process.exit(0)
