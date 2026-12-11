import type { DocRoutesPolicy } from '#vendor/utils/routing/doc-routes-policy.js'

/**
 * The cases of the `/doc/routes` rule (docRoutesPolicy), as environment variables. One table for
 * the three places that apply the rule: the policy read from the real config, the start check
 * (validate-runtime-config) and the registration of the route (server), so they cannot drift.
 * A variable set to `undefined` is removed from the environment.
 */
export interface DocRoutesCase {
    readonly name: string
    readonly env: Readonly<Record<DocRoutesVariable, string | undefined>>
    readonly expected: DocRoutesPolicy
}

type DocRoutesVariable = 'APP_ENV' | 'NODE_ENV' | 'DOC_PAGE' | 'APP_IS_PRODUCTION' | 'SERVE_STATIC'

const VARIABLES: readonly DocRoutesVariable[] = [
    'APP_ENV',
    'NODE_ENV',
    'DOC_PAGE',
    'APP_IS_PRODUCTION',
    'SERVE_STATIC',
]

const make = (
    name: string,
    expected: DocRoutesPolicy,
    env: Partial<Record<DocRoutesVariable, string | undefined>>,
): DocRoutesCase => ({
    name,
    expected,
    env: {
        APP_ENV: undefined,
        NODE_ENV: 'test',
        DOC_PAGE: undefined,
        APP_IS_PRODUCTION: undefined,
        SERVE_STATIC: undefined,
        ...env,
    },
})

export const DOC_ROUTES_CASES: readonly DocRoutesCase[] = [
    make('APP_ENV=local', 'enabled', { APP_ENV: 'local', DOC_PAGE: 'true' }),
    make('APP_ENV=development', 'enabled', { APP_ENV: 'development', DOC_PAGE: 'true' }),
    make('APP_ENV=dev', 'enabled', { APP_ENV: 'dev', DOC_PAGE: 'true' }),
    make('APP_ENV=" Dev " (trimmed, any case)', 'enabled', { APP_ENV: ' Dev ', DOC_PAGE: 'on' }),
    make('APP_ENV=local, SERVE_STATIC=true', 'enabled', {
        APP_ENV: 'local',
        DOC_PAGE: 'true',
        SERVE_STATIC: 'true',
    }),
    make('APP_ENV=local, SERVE_STATIC=false', 'enabled', {
        APP_ENV: 'local',
        DOC_PAGE: 'true',
        SERVE_STATIC: 'false',
    }),

    make('DOC_PAGE=false, APP_ENV=local', 'disabled', { APP_ENV: 'local', DOC_PAGE: 'false' }),
    make('DOC_PAGE=false, APP_ENV=production', 'disabled', {
        APP_ENV: 'production',
        DOC_PAGE: 'false',
    }),
    make('no DOC_PAGE, APP_ENV=local', 'disabled', { APP_ENV: 'local' }),
    make('no DOC_PAGE, APP_ENV=staging', 'disabled', { APP_ENV: 'staging' }),
    make('no DOC_PAGE, APP_ENV=production', 'disabled', { APP_ENV: 'production' }),
    make('no DOC_PAGE, no APP_ENV', 'disabled', {}),

    make('no APP_ENV', 'refuse', { DOC_PAGE: 'true' }),
    make('no APP_ENV, NODE_ENV=development', 'refuse', {
        DOC_PAGE: 'true',
        NODE_ENV: 'development',
    }),
    make('APP_ENV empty', 'refuse', { APP_ENV: '', DOC_PAGE: 'true' }),
    make('APP_ENV=staging', 'refuse', { APP_ENV: 'staging', DOC_PAGE: 'true' }),
    make('APP_ENV=test', 'refuse', { APP_ENV: 'test', DOC_PAGE: 'true' }),
    make('APP_ENV=production', 'refuse', { APP_ENV: 'production', DOC_PAGE: 'true' }),
    make('APP_ENV=production, APP_IS_PRODUCTION=false', 'refuse', {
        APP_ENV: 'production',
        DOC_PAGE: 'true',
        APP_IS_PRODUCTION: 'false',
    }),
    make('APP_ENV=dev, APP_IS_PRODUCTION=true', 'refuse', {
        APP_ENV: 'dev',
        DOC_PAGE: 'true',
        APP_IS_PRODUCTION: 'true',
    }),
]

/** Puts the case's variables into process.env; the returned function puts the old ones back. */
export function applyDocRoutesEnv(testCase: DocRoutesCase): () => void {
    const saved = VARIABLES.map((key) => [key, process.env[key]] as const)
    const put = (key: string, value: string | undefined): void => {
        if (value === undefined) Reflect.deleteProperty(process.env, key)
        else process.env[key] = value
    }
    for (const key of VARIABLES) put(key, testCase.env[key])
    return () => {
        for (const [key, value] of saved) put(key, value)
    }
}
