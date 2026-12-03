import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import type { ConfigEnv, Plugin } from 'vite'

// A Vite config reads `shared` by path, not through shared/dist (feat-193); json.ts has no imports.
import { parseJson } from '../shared/src/utils/json'

/**
 * The release mark of a build, `BUILD_TIMESTAMP` (feat-307).
 *
 * A string of a millisecond epoch, as `env.d.ts` declares it: the page compares it with the
 * service worker's (sw-manager.ts: a worker built more than ten minutes after the page is a new
 * release), and the worker names its cache with it and compares that name with `caches.keys()`,
 * which are strings (a number made `activate` delete the cache `install` had just filled,
 * feat-302/306).
 *
 * The app (vite.config.ts) and the service worker (vite.sw.config.ts) are two `vite build` runs.
 * The app build takes BUILD_TIMESTAMP from the environment (a reproducible build) or the time of
 * the build, and writes it to build-meta.json (vite.build-meta.ts); the worker build reads it
 * there, so the two carry one mark however they are started. The value is checked only by a
 * build: the dev server and vitest warn about a stray one and use the time.
 */

const MS_EPOCH = /^\d{13}$/

const BUILD_META = 'build-meta.json'

/** `value` as a millisecond epoch, or why it is not one. */
function checkMsEpoch(value: string, source: string): string {
    if (MS_EPOCH.test(value)) return value
    if (/^\d{10}$/.test(value)) {
        throw new Error(
            `${source} "${value}" looks like seconds: it must be milliseconds since the epoch (13 digits, e.g. Date.now())`,
        )
    }
    throw new Error(`${source} must be a millisecond epoch (13 digits), got "${value}"`)
}

const now = (): string => String(Date.now())

const defineTimestamp = (value: string) => ({ define: { BUILD_TIMESTAMP: JSON.stringify(value) } })

export interface BuildTimestampOptions {
    env?: NodeJS.ProcessEnv
    /** Where a stray value outside a build is reported. */
    warn?: (message: string) => void
}

/** The mark of the app build (vite.config.ts). */
export const buildTimestamp = ({
    env = process.env,
    warn = (message) => {
        console.warn(message)
    },
}: BuildTimestampOptions = {}): Plugin => ({
    name: 'build-timestamp',
    config(_config, { command }: ConfigEnv) {
        // An empty value counts as unset.
        const value = env.BUILD_TIMESTAMP
        if (value === undefined || value === '') return defineTimestamp(now())
        if (command === 'build') return defineTimestamp(checkMsEpoch(value, 'BUILD_TIMESTAMP'))
        try {
            return defineTimestamp(checkMsEpoch(value, 'BUILD_TIMESTAMP'))
        } catch (error) {
            warn(`${(error as Error).message}; ignored outside a build`)
            return defineTimestamp(now())
        }
    },
})

export interface WorkerBuildTimestampOptions {
    /** The dist/ of the app build, where build-meta.json is. */
    outDir: string
}

/** The mark of the worker build (vite.sw.config.ts): the one of the app build in `outDir`. */
export const workerBuildTimestamp = ({ outDir }: WorkerBuildTimestampOptions): Plugin => ({
    name: 'worker-build-timestamp',
    config(_config, { command }: ConfigEnv) {
        if (command !== 'build') return defineTimestamp(now())
        const file = join(outDir, BUILD_META)
        let text: string
        try {
            text = readFileSync(file, 'utf8')
        } catch {
            throw new Error(
                `service worker: no ${file}; build the app first (vite build), then the worker`,
            )
        }
        // feat-325: read into `unknown`; a file that is not a JSON object with a string or number
        // mark is the same as a missing app build.
        const meta = parseJson(text)
        const mark =
            typeof meta === 'object' && meta !== null && 'buildTimestamp' in meta
                ? meta.buildTimestamp
                : undefined
        if (typeof mark !== 'string' && typeof mark !== 'number') {
            throw new Error(
                `service worker: no buildTimestamp in ${file}; build the app first (vite build), then the worker`,
            )
        }
        return defineTimestamp(checkMsEpoch(String(mark), `buildTimestamp of ${file}`))
    },
})
