import { afterEach, describe, expect, it, vi } from 'vitest'

// The production mode is read once, by #config/app.js, from APP_ENV, NODE_ENV and
// APP_IS_PRODUCTION; every consumer reads `isProductionLike`. Each case sets the three variables,
// resets the module registry and loads the config again.

const KEYS = ['APP_ENV', 'NODE_ENV', 'APP_IS_PRODUCTION'] as const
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
    for (const key of KEYS) {
        const value = original[key]
        if (value === undefined) delete process.env[key]
        else process.env[key] = value
    }
    vi.resetModules()
    vi.doUnmock('pino-pretty')
})

async function loadApp(vars: Vars) {
    setEnv(vars)
    vi.resetModules()
    return (await import('./app.js')).default
}

describe('production mode from APP_ENV, NODE_ENV and APP_IS_PRODUCTION', () => {
    it.each<[string, Vars, boolean]>([
        ['nothing set', {}, false],
        ['APP_ENV=local', { APP_ENV: 'local' }, false],
        ['APP_ENV=production', { APP_ENV: 'production' }, true],
        ['APP_ENV=prod, any case and spaces', { APP_ENV: ' Prod ' }, true],
        ['NODE_ENV=production alone', { NODE_ENV: 'production' }, true],
        ['NODE_ENV=test alone', { NODE_ENV: 'test' }, false],
        ['APP_ENV wins over NODE_ENV', { APP_ENV: 'local', NODE_ENV: 'production' }, false],
        ['APP_ENV=staging', { APP_ENV: 'staging' }, false],
        [
            'APP_ENV=staging, APP_IS_PRODUCTION=true',
            { APP_ENV: 'staging', APP_IS_PRODUCTION: 'true' },
            true,
        ],
        [
            'APP_ENV=local, APP_IS_PRODUCTION=true',
            { APP_ENV: 'local', APP_IS_PRODUCTION: 'true' },
            true,
        ],
        [
            'APP_ENV=local, APP_IS_PRODUCTION=false',
            { APP_ENV: 'local', APP_IS_PRODUCTION: 'false' },
            false,
        ],
        [
            'production, APP_IS_PRODUCTION=true',
            { APP_ENV: 'production', APP_IS_PRODUCTION: 'true' },
            true,
        ],
        [
            'local run of a production build (compose)',
            { APP_ENV: 'local', NODE_ENV: 'production', APP_IS_PRODUCTION: 'false' },
            false,
        ],
    ])('%s → isProductionLike %s', async (_name, vars, expected) => {
        const config = await loadApp(vars)
        expect(config.isProductionLike).toBe(expected)
        expect(config.configError).toBeNull()
    })

    it.each<[string, Vars, string]>([
        [
            'APP_ENV=production',
            { APP_ENV: 'production', APP_IS_PRODUCTION: 'false' },
            'APP_ENV=production',
        ],
        ['APP_ENV=prod', { APP_ENV: 'prod', APP_IS_PRODUCTION: 'false' }, 'APP_ENV=prod'],
        [
            'NODE_ENV=production without APP_ENV',
            { NODE_ENV: 'production', APP_IS_PRODUCTION: 'false' },
            'NODE_ENV=production',
        ],
    ])(
        'a production name with APP_IS_PRODUCTION=false is refused: %s',
        async (_name, vars, named) => {
            const config = await loadApp(vars)
            expect(config.configError).toContain(`APP_IS_PRODUCTION=false contradicts ${named}`)
            expect(config.configError).toContain('APP_ENV=local')
        },
    )

    it('keeps the conflict beside an unreadable flag', async () => {
        const config = await loadApp({ APP_ENV: 'production', APP_IS_PRODUCTION: 'maybe' })
        expect(config.configError).not.toBeNull()
    })
})

describe('the logger follows isProductionLike', () => {
    async function prettyBuilt(vars: Vars): Promise<boolean> {
        setEnv(vars)
        vi.resetModules()
        const build = vi.fn(() => ({ write: () => undefined }))
        vi.doMock('pino-pretty', () => ({ build }))
        await import('#logger')
        return build.mock.calls.length > 0
    }

    it.each<[string, Vars, boolean]>([
        ['local', { APP_ENV: 'local' }, true],
        ['APP_ENV=production', { APP_ENV: 'production' }, false],
        ['NODE_ENV=production alone', { NODE_ENV: 'production' }, false],
        [
            'APP_IS_PRODUCTION=true under APP_ENV=local',
            { APP_ENV: 'local', APP_IS_PRODUCTION: 'true' },
            false,
        ],
    ])('%s: pretty output %s', async (_name, vars, pretty) => {
        expect(await prettyBuilt(vars)).toBe(pretty)
    })
})
