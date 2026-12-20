import { ms } from 'shared/brand'

import type { ThrottlePolicy } from '#config/throttle-policy.js'
import { createEnvReader } from '#vendor/utils/env/env-reader.js'
import { declareEnv } from '#vendor/utils/env/env-semantics.js'

// The cluster-wide budget of WebSocket upgrades (level 2, after the local level 1). The core reads
// it (vendor/utils/rate-limit/upgrade-rate-limit.ts) without loading the registry of the
// application's policies; the registry includes this very object (config/throttle-policies.ts),
// so its checks (unique scopes, limits, windows) and its startup error cover it.

// The empty-value semantics of each variable (vendor/utils/env/env-semantics.ts).
export const WS_UPGRADE_THROTTLE_ENV_SPEC = declareEnv({
    WS_UPGRADE_SHARED_RATE_LIMIT_MAX: 'default',
    WS_UPGRADE_SHARED_RATE_LIMIT_WINDOW_MS: 'default',
})

const reader = createEnvReader(process.env, WS_UPGRADE_THROTTLE_ENV_SPEC)

export const wsUpgradeShared = {
    scope: 'upgrade',
    keyBy: 'ip',
    algorithm: 'sliding-log',
    limit: reader.int('WS_UPGRADE_SHARED_RATE_LIMIT_MAX', 60, { min: 0 }),
    windowMs: ms(reader.int('WS_UPGRADE_SHARED_RATE_LIMIT_WINDOW_MS', 60_000, { min: 1 })),
    disableable: true,
    onRedisError: 'skip',
} as const satisfies ThrottlePolicy

/** A WS_UPGRADE_SHARED_RATE_LIMIT_* value that does not parse; null when both are valid. */
export const wsUpgradeThrottleConfigError: string | null = reader.error
