// `make env`: creates packages/backend/.env from .env.example when it is missing, with the
// secrets a local run needs filled in: APP_KEY, MFA_ENCRYPTION_KEYS (one key, `k1`), the queue keys
// (QUEUE_PAYLOAD_KEYS, one key `k1`; QUEUE_DEDUPE_KEY) and the demo
// accounts of `db:seed --demo` (example.com addresses, random passwords, printed once). In an
// existing .env only the queue keys are added when they are missing or empty (the mail jobs need
// them at startup); every other line stays as it is.
//
// Usage: node scripts/env-init.mjs [envFile]
import { randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const DEMO_ADMIN_EMAIL = 'admin@example.com'
export const DEMO_USER_EMAIL = 'user@example.com'

const password = (random) => random(18).toString('base64url')

/**
 * The values to fill: each one only where the template leaves the variable empty.
 * `random(n)` returns n random bytes.
 */
export function secretsFor(random = randomBytes) {
    return {
        APP_KEY: random(32).toString('base64url'),
        MFA_ENCRYPTION_KEYS: `k1:${random(32).toString('base64')}`,
        QUEUE_PAYLOAD_KEYS: `k1:${random(32).toString('base64')}`,
        QUEUE_DEDUPE_KEY: random(32).toString('base64'),
        SEED_ADMIN_EMAIL: DEMO_ADMIN_EMAIL,
        SEED_ADMIN_PASSWORD: password(random),
        SEED_USER_EMAIL: DEMO_USER_EMAIL,
        SEED_USER_PASSWORD: password(random),
    }
}

/** The template with every empty `NAME=` line of `values` set; other lines stay as they are. */
export function fillEnv(template, values) {
    return template
        .split('\n')
        .map((line) => {
            const match = /^([A-Z][A-Z0-9_]*)=\s*$/.exec(line)
            if (match === null || !(match[1] in values)) return line
            return `${match[1]}=${values[match[1]]}`
        })
        .join('\n')
}

/** The variables an existing .env gets when it lacks them. */
export const QUEUE_KEY_NAMES = ['QUEUE_PAYLOAD_KEYS', 'QUEUE_DEDUPE_KEY']

/**
 * `content` with each queue key that is missing or empty set to a new value: an empty `NAME=` line
 * is filled in place, a missing one appended. Returns the new text and the names it added.
 */
export function addMissingQueueKeys(content, random = randomBytes) {
    const values = secretsFor(random)
    const added = []
    let text = content
    for (const name of QUEUE_KEY_NAMES) {
        const set = new RegExp(`^${name}=[ \\t]*\\S`, 'm')
        if (set.test(text)) continue
        const empty = new RegExp(`^${name}=[ \\t]*$`, 'm')
        if (empty.test(text)) {
            text = text.replace(empty, `${name}=${values[name]}`)
        } else {
            text = `${text}${text === '' || text.endsWith('\n') ? '' : '\n'}${name}=${values[name]}\n`
        }
        added.push(name)
    }
    return { content: text, added }
}

/**
 * Creates `envFile` from `exampleFile`; returns what happened and the filled values. The file is
 * created exclusively (`wx`): a .env that appears meanwhile, from another run, is never replaced.
 */
export function initEnv(envFile, exampleFile, random = randomBytes) {
    const values = secretsFor(random)
    const content = fillEnv(readFileSync(exampleFile, 'utf8'), values)
    try {
        writeFileSync(envFile, content, { mode: 0o600, flag: 'wx' })
    } catch (error) {
        if (error?.code !== 'EEXIST') throw error
        const existing = readFileSync(envFile, 'utf8')
        const { content: withKeys, added } = addMissingQueueKeys(existing, random)
        if (added.length > 0) writeFileSync(envFile, withKeys)
        return { created: false, added }
    }
    return { created: true, values }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const envFile =
        process.argv[2] ?? fileURLToPath(new URL('../packages/backend/.env', import.meta.url))
    const result = initEnv(envFile, `${envFile}.example`)
    if (!result.created) {
        console.log(
            result.added.length === 0
                ? `${envFile} already exists, left as is`
                : `${envFile} already exists; added the missing ${result.added.join(' and ')}`,
        )
    } else {
        const { values } = result
        console.log(
            `Created ${envFile} with a new APP_KEY, MFA_ENCRYPTION_KEYS, QUEUE_PAYLOAD_KEYS and QUEUE_DEDUPE_KEY.`,
        )
        console.log('Demo accounts for `make db-seed ARGS=--demo` (saved in .env):')
        console.log(`  admin  ${values.SEED_ADMIN_EMAIL}  ${values.SEED_ADMIN_PASSWORD}`)
        console.log(`  user   ${values.SEED_USER_EMAIL}  ${values.SEED_USER_PASSWORD}`)
        console.log('Optional settings (mail, S3, AI, OAuth, push…): .env.optional.example')
    }
}
