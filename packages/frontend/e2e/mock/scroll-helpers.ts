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
 * Scrolls the window to `y` at once as the user would: a wheel event first (it does not move the
 * window itself), which the router takes as the user's input. After a fragment landing the router
 * holds the target for up to 3 s (Р5) and would put it back on the next change of the content,
 * as it does to any scroll the user did not make.
 */
export const userScrollTo = async (page: Page, y: number): Promise<void> => {
    await page.evaluate("document.dispatchEvent(new WheelEvent('wheel', { bubbles: true }))")
    await scrollTo(page, y)
}

/**
 * One wheel event at the mouse position. Firefox moves ~577 px per event whatever `dy`, and
 * smoothly: to reach something, wheel inside `expect(...).toPass()`.
 */
export const wheel = (page: Page, dy: number): Promise<void> => page.mouse.wheel(0, dy)

/** Two animation frames: time for the router's scroll behaviour to act on what just happened. */
export const settle = async (page: Page): Promise<void> => {
    await page.evaluate(
        'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))',
    )
}

/** Whether the document is taller than the window, so that the window can scroll. */
export const windowOverflows = (page: Page): Promise<boolean> =>
    page.evaluate<boolean>(
        'document.documentElement.scrollHeight - document.documentElement.clientHeight > 1',
    )

/** Whether the engine keeps the visible content in place when rows are inserted above it. */
export const hasScrollAnchoring = (page: Page): Promise<boolean> =>
    page.evaluate<boolean>("CSS.supports('overflow-anchor', 'auto')")

/**
 * Where an anchor lands and where a pinned element sits, in px from the top of the window:
 * `--app-header-offset + --space-4` (Р5), measured with a probe inside `.app-container`.
 */
export const anchorTop = (page: Page): Promise<number> =>
    page.evaluate<number>(
        '(() => { const probe = document.createElement("div"); ' +
            'probe.style.cssText = "position: absolute; visibility: hidden; ' +
            'height: calc(var(--app-header-offset) + var(--space-4))"; ' +
            'document.querySelector(".app-container").appendChild(probe); ' +
            'const height = probe.getBoundingClientRect().height; probe.remove(); return height })()',
    )

/** The top of the element in px from the top of the window. */
export const topOf = (page: Page, selector: string): Promise<number> =>
    page.evaluate<number>(
        `document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().top`,
    )
