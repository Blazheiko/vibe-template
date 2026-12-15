import { Redis } from 'ioredis'
import logger from '#logger'
import { createRedisHealth, createWithRedis } from '#database/redis-health.js'
import { mainRedisOptions } from '#database/redis-main-options.js'

export { mainRedisOptions }

// Lazy: importing this module (the route table does, through the controllers) opens nothing.
// The process that talks to Redis opens the connection with connectMainRedis(); from then on
// the client reconnects in the background as before.
const client = new Redis({ ...mainRedisOptions, lazyConnect: true })

/** Also the client's `error` listener: no "Unhandled error event" output. */
export const redisHealth = createRedisHealth(client, { logger })

export const withRedis = createWithRedis(client, redisHealth)

/**
 * Opens the connection of the main client: the server at start (src/index.ts) and each CLI that
 * uses Redis. Idempotent. A failed first attempt is not thrown: the client keeps retrying and
 * the health listener logs the outage.
 */
export function connectMainRedis(): void {
    if (client.status !== 'wait') return
    client.connect().catch(() => {
        // The `error` listener of redisHealth has the cause; reconnection follows retryStrategy.
    })
}

export default client
