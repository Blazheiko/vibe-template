import process from 'node:process'

/**
 * The release mark of a build, as `define` takes it (a JSON string literal).
 *
 * A string, as `env.d.ts` declares it: the page compares it with the service worker's
 * (sw-manager.ts), and the worker names its cache with it and compares that name with
 * `caches.keys()`, which are strings (a number made `activate` delete the cache `install` had
 * just filled, feat-302/306).
 *
 * The app (vite.config.ts) and the service worker (vite.sw.config.ts) are two `vite build` runs.
 * The `build` script of package.json sets BUILD_TIMESTAMP once, so both carry the same mark
 * (feat-307); without it (the dev server, a single build) the time of this run.
 */
export function buildTimestamp(env: NodeJS.ProcessEnv = process.env): string {
    // An empty value counts as unset.
    const value = env.BUILD_TIMESTAMP || String(Date.now())
    if (!/^\d+$/.test(value)) {
        throw new Error(
            `BUILD_TIMESTAMP must be a string of digits (ms since epoch), got "${value}"`,
        )
    }
    return JSON.stringify(value)
}
