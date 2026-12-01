import type { Plugin } from 'vite'

// Source, not the package: see the note in vite.product.ts (feat-193).
import { DEFAULT_API_PREFIX, normalizeApiPrefix } from '../shared/src/api-prefix/index'

/**
 * Writes `build-meta.json` next to index.html: the API prefix this bundle was built for.
 *
 * The prefix is compiled in (VITE_API_PATH_PREFIX), while the backend reads its own at run time
 * (API_PATH_PREFIX). When the backend serves this build (SERVE_STATIC), it compares the two at
 * startup and logs a mismatch — otherwise the SPA's calls never reach the API, with nothing to
 * say why (feat-153; packages/backend/src/vendor/start/static-build-meta.ts).
 *
 * feat-307: also the release mark of the build (BUILD_TIMESTAMP, vite.build-timestamp.ts), which
 * the service worker build reads so the two carry the same one.
 */
export const buildMeta = (): Plugin => {
    let apiPathPrefix = DEFAULT_API_PREFIX
    let buildTimestamp: unknown = null
    return {
        name: 'build-meta',
        apply: 'build',
        configResolved(config) {
            apiPathPrefix = normalizeApiPrefix(
                config.env.VITE_API_PATH_PREFIX as string | undefined,
            )
            const defined = config.define?.BUILD_TIMESTAMP
            buildTimestamp = typeof defined === 'string' ? (JSON.parse(defined) as unknown) : null
        },
        generateBundle() {
            this.emitFile({
                type: 'asset',
                fileName: 'build-meta.json',
                source: `${JSON.stringify({ apiPathPrefix, buildTimestamp })}\n`,
            })
        },
    }
}
