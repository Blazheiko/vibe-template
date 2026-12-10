import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// The app draws only the default palette here (a project without the `themes` module).
vi.mock('@/utils/palettes', () => ({
    PALETTES: ['ocean'],
    drawnPalette: (value: string | null) => (value === 'ocean' ? value : null),
}))

const { useStateStore } = await import('@/stores/state')
const { applyFirstFrame } = await import('@/theme-boot')

describe('a saved palette the app does not draw', () => {
    beforeEach(() => {
        localStorage.clear()
        document.documentElement.setAttribute('data-theme', 'ocean')
        setActivePinia(createPinia())
    })

    it('is shown as the default palette by the store, the saved value kept', () => {
        localStorage.setItem('colorTheme', 'mint')
        const state = useStateStore()
        expect(state.colorTheme).toBe('ocean')
        expect(localStorage.getItem('colorTheme')).toBe('mint')
    })

    it('leaves the first frame as index.html has it', () => {
        localStorage.setItem('colorTheme', 'rose')
        applyFirstFrame()
        expect(document.documentElement.getAttribute('data-theme')).toBe('ocean')
    })
})
