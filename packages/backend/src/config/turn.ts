import { env } from 'node:process'

import { createEnvReader } from '#vendor/utils/env/env-reader.js'
import { declareEnv } from '#vendor/utils/env/env-semantics.js'

// The empty-value semantics of each variable (vendor/utils/env/env-semantics.ts): TURN is on when
// both are set, off when neither is; one alone is a config error.
export const TURN_ENV_SPEC = declareEnv({
    TURN_SECRET: 'disable',
    TURN_HOST: 'disable',
})

export interface TurnConfig {
    secret: string
    host: string
    ttlSeconds: number
    /** A half-configured TURN server, or `null`; `validateRuntimeConfig` reports it. */
    configError: string | null
}

export function readTurnConfig(source: NodeJS.ProcessEnv = env): TurnConfig {
    const reader = createEnvReader(source, TURN_ENV_SPEC)
    const on = reader.group('TURN', ['TURN_SECRET', 'TURN_HOST'])
    return {
        secret: on ? reader.string('TURN_SECRET', '') : '',
        host: on ? reader.string('TURN_HOST', '') : '',
        ttlSeconds: 3600,
        configError: reader.error,
    }
}

const config: Readonly<TurnConfig> = Object.freeze(readTurnConfig())

export default config
