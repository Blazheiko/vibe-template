import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

// feat-291: the state store gives its window listeners back when it is disposed.

describe('the state store window listeners', () => {
    afterEach(() => {
        vi.unstubAllGlobals()
        vi.restoreAllMocks()
    })

    it('removes the display-mode and resize listeners on $dispose', async () => {
        const queries: { added: unknown[]; removed: unknown[] }[] = []
        vi.stubGlobal(
            'matchMedia',
            vi.fn(() => {
                const query = { added: [] as unknown[], removed: [] as unknown[] }
                queries.push(query)
                return {
                    matches: false,
                    addEventListener: (_: string, listener: unknown) => query.added.push(listener),
                    removeEventListener: (_: string, listener: unknown) =>
                        query.removed.push(listener),
                }
            }),
        )
        const add = vi.spyOn(window, 'addEventListener')
        const remove = vi.spyOn(window, 'removeEventListener')
        setActivePinia(createPinia())
        const { useStateStore } = await import('../state')
        const store = useStateStore()
        const resize = add.mock.calls.find((call) => (call[0] as unknown) === 'resize')?.[1]
        expect(resize).toBeDefined()

        store.$dispose()

        expect(remove).toHaveBeenCalledWith('resize', resize)
        const displayModes = queries.filter((query) => query.added.length > 0)
        expect(displayModes.length).toBeGreaterThan(0)
        for (const query of displayModes) expect(query.removed).toEqual(query.added)
    })
})
