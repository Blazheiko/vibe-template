import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

/**
 * `/theme-boot.js`, the first frame without a palette or mode flash (feat-304, Р14).
 *
 * src/theme-boot.ts is built in memory into one IIFE and served like the files of
 * `vite.product.ts`: the dev server answers it from memory, `vite build` writes it next to
 * index.html. It is an asset, not a second Rollup entry (`scripts/cold-start-budget.mjs` wants
 * exactly one entry chunk), so it works in dev, preview, the build and offline (precached).
 * index.html gets `<script src="/theme-boot.js">` at the top of <head>: a classic, synchronous
 * script on the page's own origin, which the CSP's `script-src 'self'` allows.
 */

export const THEME_BOOT_FILE = 'theme-boot.js'

const ENTRY = '\0theme-boot-entry'

/**
 * The script, minified. `sharedSource`: read `shared` from its src/, as the dev server does
 * (`vite.shared-source.ts`); the build reads dist/ like the app.
 */
export async function buildThemeBoot({ sharedSource = false } = {}): Promise<string> {
    // Loaded here, not at the top: vite.product.ts imports THEME_BOOT_FILE, and jsdom tests that
    // read that list must not load esbuild (it refuses jsdom's TextEncoder).
    const { build, defaultClientConditions } = await import('vite')
    const source = fileURLToPath(new URL('./src/theme-boot.ts', import.meta.url))
    const output = await build({
        configFile: false,
        envFile: false,
        publicDir: false,
        logLevel: 'silent',
        root: fileURLToPath(new URL('.', import.meta.url)),
        resolve: {
            alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
            conditions: sharedSource
                ? ['shared-source', ...defaultClientConditions]
                : [...defaultClientConditions],
        },
        plugins: [
            {
                name: 'theme-boot-entry',
                resolveId: (id) => (id === ENTRY ? ENTRY : null),
                load: (id) =>
                    id === ENTRY
                        ? `import { applyFirstFrame } from ${JSON.stringify(source)}\napplyFirstFrame()\n`
                        : null,
            },
        ],
        build: {
            write: false,
            // The browser floor of the app (vite.config.ts).
            target: ['es2020', 'edge88', 'firefox78', 'chrome87', 'safari14'],
            minify: true,
            modulePreload: false,
            rollupOptions: {
                input: ENTRY,
                // Only the entry runs code; an imported module counts only for what it
                // exports (shared/enums would otherwise bring its language tables along).
                treeshake: { moduleSideEffects: (id) => id === ENTRY },
                output: { format: 'iife', entryFileNames: THEME_BOOT_FILE },
            },
        },
    })
    const chunk = (Array.isArray(output) ? output : [output])
        .flatMap((result) => ('output' in result ? result.output : []))
        .find((item) => item.type === 'chunk')
    if (chunk === undefined) throw new Error('theme-boot: the build produced no script')
    return chunk.code
}

export const themeBoot = (): Plugin => {
    let serving = false
    return {
        name: 'theme-boot',
        configResolved(config) {
            serving = config.command === 'serve'
        },
        // Not `pre`: a classic script injected before Vite parses the HTML would get its
        // "can't be bundled without type=module" warning.
        transformIndexHtml: () => [
            {
                tag: 'script',
                attrs: { src: `/${THEME_BOOT_FILE}` },
                injectTo: 'head-prepend',
            },
        ],
        configureServer(server) {
            server.middlewares.use((req, res, next) => {
                const path = new URL(req.url ?? '/', 'http://localhost').pathname
                if (path !== `/${THEME_BOOT_FILE}`) {
                    next()
                    return
                }
                // Built per request: a few milliseconds, and an edit of the source is live.
                buildThemeBoot({ sharedSource: serving }).then(
                    (code) => {
                        res.setHeader('Content-Type', 'text/javascript; charset=utf-8')
                        res.end(code)
                    },
                    (error: unknown) => {
                        next(error)
                    },
                )
            })
        },
        async generateBundle() {
            this.emitFile({
                type: 'asset',
                fileName: THEME_BOOT_FILE,
                source: await buildThemeBoot(),
            })
        },
    }
}
