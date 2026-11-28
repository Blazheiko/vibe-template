import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

// feat-284: the store and isPwaMode work where there is no window.matchMedia (a test DOM).

describe('the state store without matchMedia', () => {
    afterEach(() => {
        vi.unstubAllGlobals()
    })

    it('builds, and says the app is not a PWA', async () => {
        vi.stubGlobal('matchMedia', undefined)
        expect(typeof window.matchMedia).not.toBe('function')
        setActivePinia(createPinia())
        const { useStateStore } = await import('../state')
        const store = useStateStore()
        expect(store.isPWAMode).toBe(false)
    })
})
