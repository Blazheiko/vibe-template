import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { readQueueConfig } from '../config/queue.js'
import { readEnvKey } from './mfa-keys-env.js'
import { runQueueKeys } from './queue-keys-run.js'

const PAYLOAD = 'QUEUE_PAYLOAD_KEYS'
const DEDUPE = 'QUEUE_DEDUPE_KEY'
const b64 = (byte: number): string => Buffer.alloc(32, byte).toString('base64')

describe('queue:keys run (feat-448)', () => {
    let dir: string
    let envPath: string
    const run = (args: string[], shell: Record<string, string | undefined> = {}) =>
        runQueueKeys({ args, shell, envPath })
    const fileValue = (key: string): string => readEnvKey(readFileSync(envPath, 'utf8'), key)

    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'queue-keys-run-'))
        envPath = join(dir, '.env')
    })
    afterEach(() => {
        rmSync(dir, { recursive: true, force: true })
    })

    it('--write fills both keys, in a form the server reads', () => {
        writeFileSync(envPath, `${PAYLOAD}=\n`)
        const result = run(['--write'])
        expect(result.code).toBe(0)
        const config = readQueueConfig({
            [PAYLOAD]: fileValue(PAYLOAD),
            [DEDUPE]: fileValue(DEDUPE),
        })
        expect(config.configError).toBeNull()
        expect(config.payloadKeys.map((key) => key.id)).toEqual(['k1'])
        expect(config.dedupeKey).toHaveLength(32)
    })

    it('--write keeps a key already set and fills the other one', () => {
        writeFileSync(envPath, `${DEDUPE}="${b64(3)}"\n`)
        const result = run(['--write'])
        expect(result.code).toBe(0)
        expect(fileValue(DEDUPE)).toBe(b64(3))
        expect(fileValue(PAYLOAD)).toMatch(/^k1:/)
        expect(result.out.join('\n')).toContain('QUEUE_DEDUPE_KEY is already set and kept')
    })

    it('--write with both set refuses and points at --rotate', () => {
        writeFileSync(envPath, `${PAYLOAD}="k1:${b64(1)}"\n${DEDUPE}="${b64(3)}"\n`)
        const result = run(['--write'])
        expect(result.code).toBe(1)
        expect(result.err.join('\n')).toMatch(/already set; use --rotate/)
    })

    it('--rotate --write puts a new payload key first, keeps the old ones and the dedupe key', () => {
        writeFileSync(envPath, `${PAYLOAD}="k1:${b64(1)}"\n${DEDUPE}="${b64(3)}"\n`)
        expect(run(['--rotate', '--write']).code).toBe(0)
        const config = readQueueConfig({
            [PAYLOAD]: fileValue(PAYLOAD),
            [DEDUPE]: fileValue(DEDUPE),
        })
        expect(config.payloadKeys.map((key) => key.id)).toEqual(['k2', 'k1'])
        expect(config.payloadKeys[1]?.key.equals(Buffer.alloc(32, 1))).toBe(true)
        expect(fileValue(DEDUPE)).toBe(b64(3))
    })

    it('--check validates both values and names the broken one', () => {
        writeFileSync(envPath, `${PAYLOAD}="k1:${b64(1)}"\n${DEDUPE}="short"\n`)
        const result = run(['--check'])
        expect(result.code).toBe(1)
        expect(result.err).toEqual([
            `${DEDUPE} in ${envPath}: ${DEDUPE} must be 32 bytes in base64`,
        ])
        writeFileSync(envPath, `${PAYLOAD}="k1:${b64(1)}"\n${DEDUPE}="${b64(3)}"\n`)
        expect(run(['--check']).code).toBe(0)
    })

    it('prints new values without writing, and reads the shell before the file', () => {
        writeFileSync(envPath, '')
        const printed = run([], { [DEDUPE]: b64(4) })
        expect(printed.code).toBe(0)
        expect(printed.out.join('\n')).toMatch(/QUEUE_PAYLOAD_KEYS="k1:/)
        expect(printed.out.join('\n')).not.toMatch(/QUEUE_DEDUPE_KEY="/)
        expect(readFileSync(envPath, 'utf8')).toBe('')
        expect(run(['--write'], { [DEDUPE]: b64(4) }).code).toBe(1)
    })
})
