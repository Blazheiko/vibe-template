import { afterEach, describe, expect, it, vi } from 'vitest'

import sessionConfig, { readTokenCheckTimeoutMs } from './session.js'

// SameSite=Lax is the second line of defence behind csrf_guard: pinned so a change is deliberate.
describe('session cookie', () => {
    it('is httpOnly and SameSite=Lax', () => {
        expect(sessionConfig.cookie.sameSite).toBe('Lax')
        expect(sessionConfig.cookie.httpOnly).toBe(true)
    })
})

describe('readTokenCheckTimeoutMs (SESSION_TOKEN_CHECK_TIMEOUT_MS)', () => {
    it('defaults to 2000 ms when unset or empty', () => {
        expect(readTokenCheckTimeoutMs({})).toBe(2000)
        expect(readTokenCheckTimeoutMs({ SESSION_TOKEN_CHECK_TIMEOUT_MS: '' })).toBe(2000)
        expect(readTokenCheckTimeoutMs({ SESSION_TOKEN_CHECK_TIMEOUT_MS: '  ' })).toBe(2000)
    })

    it('reads a positive integer', () => {
        expect(readTokenCheckTimeoutMs({ SESSION_TOKEN_CHECK_TIMEOUT_MS: '750' })).toBe(750)
        expect(readTokenCheckTimeoutMs({ SESSION_TOKEN_CHECK_TIMEOUT_MS: '60000' })).toBe(60000)
    })

    it.each(['0', '-5', '1.5', 'abc', '1e3', '0x10', '60001'])('rejects %s', (value) => {
        expect(() => readTokenCheckTimeoutMs({ SESSION_TOKEN_CHECK_TIMEOUT_MS: value })).toThrow(
            /SESSION_TOKEN_CHECK_TIMEOUT_MS/,
        )
    })
})

// Read by the session store without the startup check: a bad value throws at import.
describe('SESSION_ANON_TTL', () => {
    const saved = process.env['SESSION_ANON_TTL']

    afterEach(() => {
        if (saved === undefined) delete process.env['SESSION_ANON_TTL']
        else process.env['SESSION_ANON_TTL'] = saved
        vi.resetModules()
    })

    it.each(['soon', '0s'])('%j stops the import', async (value) => {
        process.env['SESSION_ANON_TTL'] = value
        vi.resetModules()
        await expect(import('./session.js')).rejects.toThrow(
            `SESSION_ANON_TTL must be a positive duration (e.g. 2h, 30m), got "${value}"`,
        )
    })

    it('empty is the default 2h', async () => {
        process.env['SESSION_ANON_TTL'] = ''
        vi.resetModules()
        const { default: config } = await import('./session.js')
        expect(config.anonAgeSeconds).toBe(7200)
    })
})
