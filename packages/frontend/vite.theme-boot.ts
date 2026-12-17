import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

import { BROWSER_TARGETS } from './vite.targets.ts'

/**
 * `/theme-boot.js`, the first frame without a palette or mode flash.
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
/** What a stylesheet import becomes in this script: nothing (see the `theme-boot-no-css` plugin). */
const NO_CSS = '\0theme-boot-no-css'

export interface ThemeBootBuild {
    code: string
    /** The files it was made from (absolute paths): a change of one of them makes it stale. */
    inputs: string[]
}

/**
 * The script, minified, with the files it was made from. `sharedSource`: read `shared` from its
 * src/, as the dev server does (`vite.shared-source.ts`); the build reads dist/ like the app.
 */
export async function buildThemeBootModule({ sharedSource = false } = {}): Promise<ThemeBootBuild> {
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
            // The first frame sets attributes only. A stylesheet a module brings along (the palettes
            // of `themes`, imported by its entry, which utils/palettes.ts names) is the app's: here
            // it would be injected as a <style> by the script.
            {
                name: 'theme-boot-no-css',
                enforce: 'pre',
                resolveId: (id) => (/\.css(\?.*)?$/.test(id) ? NO_CSS : null),
                load: (id) => (id === NO_CSS ? 'export {}\n' : null),
            },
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
            target: BROWSER_TARGETS,
            minify: true,
            modulePreload: false,
            rolldownOptions: {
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
    // Every module of the chunk, the ones tree-shaken to nothing included (an edit can bring
    // them back); virtual ids (`\0…`) are no files.
    return { code: chunk.code, inputs: chunk.moduleIds.filter((id) => !id.startsWith('\0')) }
}

/** The script, minified (see buildThemeBootModule). */
export async function buildThemeBoot({ sharedSource = false } = {}): Promise<string> {
    return (await buildThemeBootModule({ sharedSource })).code
}

export interface ThemeBootOptions {
    /** How the dev server builds it; a test double in tests. */
    build?: (options: { sharedSource: boolean }) => Promise<ThemeBootBuild>
}

export const themeBoot = ({ build = buildThemeBootModule }: ThemeBootOptions = {}): Plugin => {
    let serving = false
    // The dev server builds it once and again only after a change of one of its inputs (the
    // watcher of the dev server tells); a failed build is not kept.
    let cached: Promise<ThemeBootBuild> | null = null
    let inputs = new Set<string>()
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
            const stale = (file: string): void => {
                if (inputs.has(file)) cached = null
            }
            server.watcher.on('change', stale)
            server.watcher.on('unlink', stale)
            const current = (): Promise<ThemeBootBuild> => {
                if (cached === null) {
                    const pending = build({ sharedSource: serving }).then((result) => {
                        inputs = new Set(result.inputs)
                        // `shared` is outside the root: the watcher must be told about it.
                        server.watcher.add(result.inputs)
                        return result
                    })
                    pending.catch(() => {
                        if (cached === pending) cached = null
                    })
                    cached = pending
                }
                return cached
            }
            server.middlewares.use((req, res, next) => {
                const path = new URL(req.url ?? '/', 'http://localhost').pathname
                if (path !== `/${THEME_BOOT_FILE}`) {
                    next()
                    return
                }
                current().then(
                    ({ code }) => {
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
