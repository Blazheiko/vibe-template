import type { Page } from '@playwright/test'

// feat-350 (Р1): the page scrolls in the window. The e2e tsconfig has no DOM library, so the page
// is read through string expressions and a typed view of `globalThis`.

interface ScrollingWindow {
    scrollTo: (options: { top: number; behavior: 'instant' }) => void
}

/** How far the window has scrolled, in px. */
export const scrollY = (page: Page): Promise<number> => page.evaluate<number>('window.scrollY')

/** Scrolls the window to `y` at once (no smooth scrolling), as far as the page allows. */
export const scrollTo = (page: Page, y: number): Promise<void> =>
    page.evaluate((top) => {
        const win = globalThis as unknown as ScrollingWindow
        win.scrollTo({ top, behavior: 'instant' })
    }, y)

/**
 * One wheel event at the mouse position. Firefox moves ~577 px per event whatever `dy`, and
 * smoothly: to reach something, wheel inside `expect(...).toPass()`.
 */
export const wheel = (page: Page, dy: number): Promise<void> => page.mouse.wheel(0, dy)

/** Whether the document is taller than the window, so that the window can scroll. */
export const windowOverflows = (page: Page): Promise<boolean> =>
    page.evaluate<boolean>(
        'document.documentElement.scrollHeight - document.documentElement.clientHeight > 1',
    )

/** Whether the engine keeps the visible content in place when rows are inserted above it. */
export const hasScrollAnchoring = (page: Page): Promise<boolean> =>
    page.evaluate<boolean>("CSS.supports('overflow-anchor', 'auto')")
