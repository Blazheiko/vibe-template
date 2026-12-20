import { env } from 'node:process'

import { parseInteger } from '#vendor/utils/env/read-int.js'
import { declareEnv } from '#vendor/utils/env/env-semantics.js'

// The empty-value semantics of each variable (vendor/utils/env/env-semantics.ts).
export const HEALTH_ENV_SPEC = declareEnv({
    READINESS_CHECK_TIMEOUT_MS: 'default',
})

// Per-dependency timeout of GET /ready.
const readTimeout = (): { readinessTimeoutMs: number; configError: string | null } => {
    const { value, error } = parseInteger(
        'READINESS_CHECK_TIMEOUT_MS',
        env['READINESS_CHECK_TIMEOUT_MS'],
        1000,
        { min: 50, max: 30_000 },
    )
    return { readinessTimeoutMs: value, configError: error }
}

export default Object.freeze(readTimeout())
