// feat-236 (Р7): a link with a fragment (`/account#sessions`) opens the page at that section. The
// section may appear only after the page has loaded its data, so it is waited for, briefly.
// Called after each navigation (router/index.ts); without a fragment nothing scrolls.

export const SCROLL_TO_HASH_WAIT_MS = 3000
const POLL_MS = 50

/**
 * feat-350 (Р5): the element a fragment points at. `id` is the fragment without `#` as the router
 * gives it (`route.hash.slice(1)`), already decoded once: it is looked up as is, never decoded
 * again (`#phase%252Ftwo` is `phase%2Ftwo`, not `phase/two`) and never read as a CSS selector
 * (`#1abc` is a valid id but no selector). An empty id points at nothing.
 */
export function findHashTarget(
    id: string,
    root: Pick<Document, 'getElementById'> = document,
): HTMLElement | null {
    if (id === '') return null
    return root.getElementById(id)
}

export interface ScrollToHashOptions {
    waitMs?: number
    root?: Pick<Document, 'getElementById'>
    /** True once the wait is no longer wanted (a newer navigation, the user scrolling). */
    cancelled?: () => boolean
}

/**
 * Scrolls to the element of a fragment once it exists; resolves whether it did. Takes the id
 * (`sessions`) or the hash (`#sessions`).
 */
export function scrollToHash(
    idOrHash: string,
    options: ScrollToHashOptions = {},
): Promise<boolean> {
    const id = idOrHash.startsWith('#') ? idOrHash.slice(1) : idOrHash
    if (id === '') return Promise.resolve(false)
    const root = options.root ?? document
    const waitMs = options.waitMs ?? SCROLL_TO_HASH_WAIT_MS
    return new Promise((resolve) => {
        const started = Date.now()
        const poll = (): void => {
            if (options.cancelled?.() === true) {
                resolve(false)
                return
            }
            const element = findHashTarget(id, root)
            if (element !== null) {
                element.scrollIntoView({ block: 'start' })
                resolve(true)
                return
            }
            if (Date.now() - started >= waitMs) {
                resolve(false)
                return
            }
            setTimeout(poll, POLL_MS)
        }
        poll()
    })
}
