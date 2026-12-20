import { afterEach, describe, expect, it, vi } from 'vitest'
import { wsUrlOf } from './ws-url.js'

// The WebSocket address follows the production mode of the app config (`isProductionLike`), the
// same mode the CSP reads, never the raw APP_ENV name.

const KEYS = ['APP_ENV', 'NODE_ENV', 'APP_IS_PRODUCTION', 'DOMAIN', 'API_PATH_PREFIX'] as const
const original = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]))

type Vars = Partial<Record<(typeof KEYS)[number], string>>

function setEnv(vars: Vars): void {
    for (const key of KEYS) {
        const value = vars[key]
        if (value === undefined) delete process.env[key]
        else process.env[key] = value
    }
}

afterEach(() => {
    setEnv(original)
    vi.resetModules()
})

async function loadAppWsUrl(vars: Vars): Promise<string> {
    setEnv({ DOMAIN: 'api.example.com', ...vars })
    vi.resetModules()
    return (await import('./ws-url.js')).appWsUrl()
}

describe('wsUrlOf', () => {
    it('uses wss in a production-like mode', () => {
        expect(
            wsUrlOf({ isProductionLike: true, domain: 'api.example.com', pathPrefix: 'api' }),
        ).toBe('wss://api.example.com/api/websocket')
    })

    it('uses ws otherwise', () => {
        expect(
            wsUrlOf({ isProductionLike: false, domain: '127.0.0.1:3000', pathPrefix: 'api' }),
        ).toBe('ws://127.0.0.1:3000/api/websocket')
    })
})

describe('appWsUrl from the environment', () => {
    it.each<[string, string, Vars]>([
        ['APP_ENV=production', 'wss', { APP_ENV: 'production' }],
        ['APP_ENV=local', 'ws', { APP_ENV: 'local' }],
        ['APP_ENV=development', 'ws', { APP_ENV: 'development' }],
        ['APP_ENV=staging', 'ws', { APP_ENV: 'staging' }],
        [
            'APP_ENV=staging, APP_IS_PRODUCTION=true',
            'wss',
            { APP_ENV: 'staging', APP_IS_PRODUCTION: 'true' },
        ],
    ])('%s → %s', async (_label, protocol, vars) => {
        expect(await loadAppWsUrl(vars)).toBe(`${protocol}://api.example.com/api/websocket`)
    })
})
