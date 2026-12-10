// The demo admin of a generated project signs in through the API as a browser does, opens a
// protected admin route, then the routes of every module of the template (workflow profiles.yml,
// .github/scripts/profiles.sh):
//
//   PROFILE_PROMPT_ROWS=<n> node .github/scripts/profile-sign-in.mjs <project dir> <template dir>
//
// Reads PORT, API_PATH_PREFIX, FRONTEND_URL and SEED_ADMIN_* from <project>/packages/backend/.env;
// the backend listens on 127.0.0.1:PORT. Steps: GET main/init (session cookie, CSRF token) →
// POST auth/login → `mfa_required` → POST auth/mfa/verify with the TOTP code of
// SEED_ADMIN_TOTP_SECRET → GET admin/users answers 200 → the probes of MODULE_PROBES: 200 for a
// module of the project's .template.json, 404 for a module of the template it lacks; a module
// without routes of its own is probed in the build of the project (`pnpm build` ran before):
// its file or text there with the module, none without. Exit 1 with the failing answer otherwise.

import { createHmac } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

/**
 * GET routes of each module of the template (modules/<name>/module.json), as the demo admin (every
 * permission), or for a module without routes what it puts into the build: `{ build: <path in
 * the project>, text?: RegExp }`, a file there (or, with `text`, a file under that folder whose
 * text matches). Every module of the template needs an entry: a module without one fails the
 * run, so a new module cannot pass unprobed.
 */
const MODULE_PROBES = {
    ai: [
        {
            path: '/prompts',
            // The list is promptService's cache, filled by promptService.load() at start: it holds
            // every row of llm_system_prompts (PROFILE_PROMPT_ROWS, counted by profiles.sh after
            // db:seed), and db:seed writes the prompts (seed of `support`), so none is an error.
            check: (json) => {
                const rows = Number(process.env.PROFILE_PROMPT_ROWS)
                if (!Number.isInteger(rows) || rows === 0) {
                    return {
                        error: `llm_system_prompts holds ${String(process.env.PROFILE_PROMPT_ROWS)} rows: db:seed wrote no prompt`,
                    }
                }
                if (!Array.isArray(json.data)) return { error: 'no data array' }
                if (json.data.length !== rows) {
                    return {
                        error: `${String(json.data.length)} prompts loaded, ${String(rows)} rows in llm_system_prompts`,
                    }
                }
                return { note: `${String(rows)} prompts loaded` }
            },
        },
    ],
    support: [{ path: '/support/chat/history' }, { path: '/admin/knowledge-base' }],
    // The providers configured on the backend (none in the run: an empty list) and the sign-in
    // methods of the demo admin.
    oauth: [
        {
            path: '/auth/oauth/providers',
            check: (json) =>
                Array.isArray(json.providers)
                    ? { note: `${String(json.providers.length)} providers` }
                    : { error: 'no providers array' },
        },
        { path: '/auth/sign-in-methods' },
    ],
    // No routes: the Sentry SDK chunk of the frontend build (a dynamic import, emitted only when
    // the module is there; @sentry/core names its SDK `sentry.javascript.<name>`).
    sentry: [{ build: 'packages/frontend/dist/assets', text: /sentry\.javascript\./ }],
    // No routes: the service worker of the frontend build (`build-sw`).
    pwa: [{ build: 'packages/frontend/dist/service-worker.js' }],
    // No routes: the rules of the extra palettes in the CSS of the frontend build.
    themes: [{ build: 'packages/frontend/dist/assets', text: /\[data-theme=mint\]/ }],
    // The push subscriptions of the demo admin (none: an empty list).
    push: [
        {
            path: '/push-subscriptions',
            check: (json) =>
                Array.isArray(json.subscriptions)
                    ? { note: `${String(json.subscriptions.length)} subscriptions` }
                    : { error: 'no subscriptions array' },
        },
    ],
}

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

/**
 * Whether the build of the project at `root` holds what a build probe names: the file, or a file
 * under the folder whose text matches.
 */
function buildHolds(root, probe) {
    const path = join(root, probe.build)
    if (probe.text === undefined) return existsSync(path) && statSync(path).isFile()
    if (!existsSync(path)) return false
    const walk = (dir) =>
        readdirSync(dir, { withFileTypes: true }).some((entry) =>
            entry.isDirectory()
                ? walk(join(dir, entry.name))
                : probe.text.test(readFileSync(join(dir, entry.name), 'utf8')),
        )
    return walk(path)
}

/** The variables of a dotenv file (KEY=VALUE lines, optional quotes). */
function readEnv(path) {
    const env = {}
    for (const line of readFileSync(path, 'utf8').split('\n')) {
        const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim())
        if (match === null) continue
        env[match[1]] = match[2].replace(/^(["'])(.*)\1$/, '$2')
    }
    return env
}

function base32Decode(text) {
    let bits = 0
    let value = 0
    const out = []
    for (const char of text.replace(/=+$/, '').toUpperCase()) {
        const index = BASE32.indexOf(char)
        if (index === -1) throw new Error('SEED_ADMIN_TOTP_SECRET is not base32')
        value = (value << 5) | index
        bits += 5
        if (bits >= 8) {
            out.push((value >>> (bits - 8)) & 255)
            bits -= 8
        }
    }
    return Buffer.from(out)
}

/** The TOTP code (RFC 6238: SHA-1, 30 s, 6 digits) of `secret` at `nowMs`. */
function totp(secret, nowMs = Date.now()) {
    const message = Buffer.alloc(8)
    message.writeBigUInt64BE(BigInt(Math.floor(nowMs / 1000 / 30)))
    const digest = createHmac('sha1', base32Decode(secret)).update(message).digest()
    const offset = digest[digest.length - 1] & 0x0f
    const binary = (digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000
    return String(binary).padStart(6, '0')
}

async function main() {
    const [root, template] = process.argv.slice(2)
    if (root === undefined || template === undefined) {
        throw new Error('usage: profile-sign-in.mjs <project dir> <template dir>')
    }
    const installed = new Set(
        JSON.parse(readFileSync(join(root, '.template.json'), 'utf8')).modules,
    )
    const catalog = readdirSync(join(template, 'modules')).filter((name) =>
        existsSync(join(template, 'modules', name, 'module.json')),
    )
    const unprobed = catalog.filter((name) => MODULE_PROBES[name] === undefined)
    if (unprobed.length > 0) {
        throw new Error(`no MODULE_PROBES entry for the module(s) ${unprobed.join(', ')}`)
    }
    const env = readEnv(join(root, 'packages/backend/.env'))
    for (const name of ['SEED_ADMIN_EMAIL', 'SEED_ADMIN_PASSWORD', 'SEED_ADMIN_TOTP_SECRET']) {
        if (!env[name]) throw new Error(`${name} is empty in packages/backend/.env`)
    }
    const api = `http://127.0.0.1:${env.PORT ?? '3000'}/${env.API_PATH_PREFIX ?? 'api'}`
    const origin = env.FRONTEND_URL ?? 'http://localhost:5173'
    const cookies = new Map()

    const call = async (method, path, body) => {
        // An unsafe request carries the token of the session main/init answers with: fetched
        // first, so the cookies below hold that session.
        const headers = { Origin: origin }
        if (body !== undefined) {
            headers['Content-Type'] = 'application/json'
            headers['X-CSRF-Token'] = await csrfToken()
        }
        if (cookies.size > 0) {
            headers.Cookie = [...cookies].map(([name, value]) => `${name}=${value}`).join('; ')
        }
        const response = await fetch(`${api}${path}`, {
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
        })
        for (const line of response.headers.getSetCookie()) {
            const [pair] = line.split(';')
            const at = pair.indexOf('=')
            cookies.set(pair.slice(0, at).trim(), pair.slice(at + 1).trim())
        }
        const text = await response.text()
        return { status: response.status, text, json: text.startsWith('{') ? JSON.parse(text) : {} }
    }
    const csrfToken = async () => {
        const init = await call('GET', '/main/init')
        if (typeof init.json.csrfToken !== 'string') fail('GET main/init: no csrfToken', init)
        return init.json.csrfToken
    }
    const fail = (what, answer) => {
        throw new Error(`${what}: HTTP ${String(answer.status)} ${answer.text.slice(0, 400)}`)
    }

    const login = await call('POST', '/auth/login', {
        identifier: env.SEED_ADMIN_EMAIL,
        password: env.SEED_ADMIN_PASSWORD,
    })
    if (login.json.status !== 'mfa_required') fail('POST auth/login: no mfa_required', login)
    console.log('  login: mfa_required')

    const verify = await call('POST', '/auth/mfa/verify', {
        method: 'totp',
        code: totp(env.SEED_ADMIN_TOTP_SECRET),
    })
    if (verify.json.status !== 'success') fail('POST auth/mfa/verify', verify)
    console.log('  mfa/verify (TOTP): success')

    const users = await call('GET', '/admin/users')
    if (users.status !== 200) fail('GET admin/users', users)
    console.log('  admin/users: 200')

    for (const name of catalog) {
        const has = installed.has(name)
        for (const probe of MODULE_PROBES[name]) {
            if (probe.build !== undefined) {
                const label = `build ${probe.build}${probe.text === undefined ? '' : ` ${String(probe.text)}`} (${name} ${has ? 'installed' : 'absent'})`
                const holds = buildHolds(root, probe)
                if (holds !== has) {
                    throw new Error(`${label}: ${holds ? 'found' : 'not found'} in the build`)
                }
                console.log(`  ${label}: ${holds ? 'found' : 'none'}`)
                continue
            }
            const answer = await call('GET', probe.path)
            const label = `GET ${probe.path.slice(1)} (${name} ${has ? 'installed' : 'absent'})`
            if (answer.status !== (has ? 200 : 404)) fail(label, answer)
            let note = ''
            if (has && probe.check !== undefined) {
                const result = probe.check(answer.json)
                if (result.error !== undefined) fail(`${label}: ${result.error}`, answer)
                note = `, ${result.note}`
            }
            console.log(`  ${label}: ${String(answer.status)}${note}`)
        }
    }
}

main().catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
})
