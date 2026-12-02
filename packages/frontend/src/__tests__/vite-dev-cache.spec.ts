// @vitest-environment node
import { EventEmitter } from 'node:events'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type * as VitePalette from '../../vite.palette'

// Review fix (feat-294, feat-304): the dev server does not rebuild /theme-boot.js on every request
// nor parse styles.css again for every index.html; it caches both and drops a cache when the dev
// server's watcher sees a change of a file it was made from.

const palette = vi.hoisted(() => ({ reads: 0, missing: false }))
vi.mock('../../vite.palette', async (importOriginal) => {
    const original = await importOriginal<typeof VitePalette>()
    return {
        ...original,
        readPalettes: (...args: Parameters<typeof original.readPalettes>) => {
            palette.reads += 1
            // styles.css between the unlink and the add of an editor that replaces the file.
            if (palette.missing) {
                throw Object.assign(new Error('ENOENT: no such file, open styles.css'), {
                    code: 'ENOENT',
                })
            }
            return original.readPalettes(...args)
        },
    }
})

const { productBranding } = await import('../../vite.product')
const { themeBoot } = await import('../../vite.theme-boot')

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url))
const STYLES = here('../styles.css')
const BOOT_SOURCE = here('../theme-boot.ts')
const KEYS = here('../utils/preference-keys.ts')
const ENUMS = here('../../../shared/src/enums/preferences.ts')

type Handler = (
    req: { url?: string },
    res: { setHeader: (name: string, value: string) => void; end: (body?: string) => void },
    next: (error?: Error) => void,
) => void

/** The parts of a Vite dev server the plugins use. */
function devServer() {
    const watcher = Object.assign(new EventEmitter(), { add: vi.fn() })
    const handlers: Handler[] = []
    const server = { watcher, middlewares: { use: (handler: Handler) => handlers.push(handler) } }
    const request = async (url: string): Promise<string | undefined> =>
        new Promise((resolve, reject) => {
            const res = {
                setHeader: vi.fn(),
                end: (body?: string) => {
                    resolve(body)
                },
            }
            const run = (index: number): void => {
                if (index >= handlers.length) {
                    resolve(undefined)
                    return
                }
                handlers[index]!({ url }, res, (error) => {
                    if (error !== undefined) reject(error)
                    else run(index + 1)
                })
            }
            run(0)
        })
    return { server, watcher, request }
}

// Plugin hooks are typed as a function or an object with a handler; ours are functions.
type Hooks = Record<string, (...args: unknown[]) => unknown>

afterEach(() => {
    palette.reads = 0
    palette.missing = false
})

describe('/theme-boot.js in dev', () => {
    const setup = () => {
        let builds = 0
        const plugin = themeBoot({
            build: () => {
                builds += 1
                return Promise.resolve({
                    code: `/* build ${String(builds)} */`,
                    inputs: [BOOT_SOURCE, KEYS, ENUMS],
                })
            },
        }) as unknown as Hooks
        const dev = devServer()
        plugin.configResolved!({ command: 'serve' })
        plugin.configureServer!(dev.server)
        return { ...dev, builds: () => builds }
    }

    it('is built once and served from the cache', async () => {
        const { request, builds } = setup()
        expect(await request('/theme-boot.js')).toBe('/* build 1 */')
        expect(await request('/theme-boot.js?v=2')).toBe('/* build 1 */')
        expect(builds()).toBe(1)
    })

    it('is built again after a change of a file it is made from, not of another file', async () => {
        const { request, watcher, builds } = setup()
        await request('/theme-boot.js')
        watcher.emit('change', here('../App.vue'))
        await request('/theme-boot.js')
        expect(builds()).toBe(1)

        for (const [count, file] of [BOOT_SOURCE, KEYS, ENUMS].entries()) {
            watcher.emit('change', file)
            expect(await request('/theme-boot.js')).toBe(`/* build ${String(count + 2)} */`)
        }
        expect(builds()).toBe(4)
    })

    it('asks the watcher to watch its inputs (shared lives outside the root)', async () => {
        const { request, watcher } = setup()
        await request('/theme-boot.js')
        expect(watcher.add).toHaveBeenCalledWith([BOOT_SOURCE, KEYS, ENUMS])
    })
})

describe('index.html colours in dev', () => {
    it('reads styles.css once, and again after it changes', () => {
        const plugin = productBranding() as unknown as Hooks & {
            transformIndexHtml: { handler: (html: string) => string }
        }
        const dev = devServer()
        plugin.configureServer!(dev.server)
        const render = () => plugin.transformIndexHtml.handler('<html data-theme="%THEME_NAME%">')

        render()
        render()
        expect(palette.reads).toBe(1)

        dev.watcher.emit('change', here('../App.vue'))
        render()
        expect(palette.reads).toBe(1)

        dev.watcher.emit('change', STYLES)
        expect(render()).toBe('<html data-theme="ocean">')
        expect(palette.reads).toBe(2)

        // feat-306: an editor that saves by replacing the file reports unlink + add, not change.
        // A page loaded in between keeps the last colours read; the add reads the new file.
        dev.watcher.emit('unlink', STYLES)
        palette.missing = true
        expect(render()).toBe('<html data-theme="ocean">')
        expect(palette.reads).toBe(3)
        palette.missing = false
        dev.watcher.emit('add', STYLES)
        render()
        render()
        expect(palette.reads).toBe(4)
    })
})
