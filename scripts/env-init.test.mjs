import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { DEMO_ADMIN_EMAIL, addMissingQueueKeys, fillEnv, initEnv, secretsFor } from './env-init.mjs'

// Deterministic bytes: every call returns n copies of the next counter value.
const counter = () => {
    let next = 1
    return (n) => Buffer.alloc(n, next++)
}

const EXAMPLE = fileURLToPath(new URL('../packages/backend/.env.example', import.meta.url))

test('fills only empty lines of the given names', () => {
    const template = [
        'APP_KEY=',
        'APP_ENV=local',
        '# APP_KEY=',
        'PGSQL_PASSWORD=',
        'SEED_USER_EMAIL=x@y.z',
    ].join('\n')
    const filled = fillEnv(template, { APP_KEY: 'k', SEED_USER_EMAIL: 'u@example.com' })
    assert.equal(
        filled,
        [
            'APP_KEY=k',
            'APP_ENV=local',
            '# APP_KEY=',
            'PGSQL_PASSWORD=',
            'SEED_USER_EMAIL=x@y.z',
        ].join('\n'),
    )
})

test('the secrets have the formats the backend expects', () => {
    const values = secretsFor(counter())
    assert.ok(values.APP_KEY.length >= 32, 'APP_KEY is at least 32 characters (OTP hashing)')
    assert.match(values.MFA_ENCRYPTION_KEYS, /^k1:[A-Za-z0-9+/]{43}=$/)
    assert.equal(Buffer.from(values.MFA_ENCRYPTION_KEYS.slice(3), 'base64').length, 32)
    assert.match(values.QUEUE_PAYLOAD_KEYS, /^k1:[A-Za-z0-9+/]{43}=$/)
    assert.equal(Buffer.from(values.QUEUE_PAYLOAD_KEYS.slice(3), 'base64').length, 32)
    assert.match(values.QUEUE_DEDUPE_KEY, /^[A-Za-z0-9+/]{43}=$/)
    assert.notEqual(values.QUEUE_PAYLOAD_KEYS.slice(3), values.MFA_ENCRYPTION_KEYS.slice(3))
    assert.equal(values.SEED_ADMIN_EMAIL, DEMO_ADMIN_EMAIL)
    assert.ok(values.SEED_ADMIN_PASSWORD.length >= 8)
    assert.notEqual(values.SEED_ADMIN_PASSWORD, values.SEED_USER_PASSWORD)
})

test('the real .env.example has an empty line for every filled value', () => {
    const template = readFileSync(EXAMPLE, 'utf8')
    for (const name of Object.keys(secretsFor())) {
        assert.match(template, new RegExp(`^${name}=$`, 'm'), `${name}= in .env.example`)
    }
})

test('creates .env once, private; an existing one only gets the missing queue keys', () => {
    const dir = mkdtempSync(join(tmpdir(), 'env-init-'))
    try {
        const env = join(dir, '.env')
        const example = join(dir, '.env.example')
        writeFileSync(example, 'APP_KEY=\nAPP_ENV=local\n')
        const first = initEnv(env, example, counter())
        assert.equal(first.created, true)
        assert.match(readFileSync(env, 'utf8'), /^APP_KEY=\S{32,}\nAPP_ENV=local\n$/)
        assert.equal(statSync(env).mode & 0o777, 0o600)

        writeFileSync(env, 'APP_KEY=mine\n')
        assert.deepEqual(initEnv(env, example), {
            created: false,
            added: ['QUEUE_PAYLOAD_KEYS', 'QUEUE_DEDUPE_KEY'],
        })
        assert.match(
            readFileSync(env, 'utf8'),
            /^APP_KEY=mine\nQUEUE_PAYLOAD_KEYS=k1:\S{44}\nQUEUE_DEDUPE_KEY=\S{44}\n$/,
        )
        // Run again: everything is set, nothing changes.
        const before = readFileSync(env, 'utf8')
        assert.deepEqual(initEnv(env, example), { created: false, added: [] })
        assert.equal(readFileSync(env, 'utf8'), before)
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
})

test('a .env created by another run after the start is never replaced', () => {
    const dir = mkdtempSync(join(tmpdir(), 'env-init-race-'))
    try {
        const env = join(dir, '.env')
        const example = join(dir, '.env.example')
        writeFileSync(example, 'APP_KEY=\n')
        // The other run wins the race: it writes .env while this one generates its values.
        const racing = (n) => {
            if (!existsSync(env)) writeFileSync(env, 'APP_KEY=theirs\n')
            return Buffer.alloc(n, 7)
        }
        const result = initEnv(env, example, racing)
        assert.equal(result.created, false)
        assert.match(readFileSync(env, 'utf8'), /^APP_KEY=theirs\n/)
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
})

test('an existing .env: an empty queue key is filled in place, a set one is kept, others untouched', () => {
    const { content, added } = addMissingQueueKeys(
        'A=1\nQUEUE_PAYLOAD_KEYS=\nQUEUE_DEDUPE_KEY=kept\nB=2\n',
        counter(),
    )
    assert.deepEqual(added, ['QUEUE_PAYLOAD_KEYS'])
    assert.match(content, /^A=1\nQUEUE_PAYLOAD_KEYS=k1:\S{44}\nQUEUE_DEDUPE_KEY=kept\nB=2\n$/)
})
