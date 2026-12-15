import { env } from 'node:process'

import { createEnvReader } from '#vendor/utils/env/env-reader.js'

// The graceful shutdown of the server process (src/index.ts).

export interface ShutdownConfig {
    /**
     * SHUTDOWN_HTTP_DRAIN_MS: how long a graceful stop waits for the HTTP requests in flight after
     * the listening socket closed (default 5000, 0…60000), inside a container's usual grace period.
     */
    httpDrainMs: number
    configError: string | null
}

export function readShutdownConfig(source: NodeJS.ProcessEnv = env): ShutdownConfig {
    const reader = createEnvReader(source)
    const httpDrainMs = reader.int('SHUTDOWN_HTTP_DRAIN_MS', 5000, { min: 0, max: 60_000 })
    return { httpDrainMs, configError: reader.error }
}

export default Object.freeze(readShutdownConfig())
