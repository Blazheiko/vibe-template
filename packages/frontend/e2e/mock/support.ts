import { expect, test as base } from '@playwright/test'
import type { Locator, Page, Request, Route } from '@playwright/test'
import { matchesContractUrl } from './mock-contract.js'
import { MOCK_API_PREFIX as apiPrefix } from '../../playwright.shared.js'
import {
    AUTH_METHODS,
    INIT_ANONYMOUS,
    initAnswer,
    MFA_STATE_NONE,
    NO_OAUTH_PROVIDERS,
    PASSKEY_OPTIONS,
    type SessionUser,
} from './fixtures.js'

// feat-069 (G2): the auth modals against faked API answers. Nothing here reaches a backend:
// every request the modals make is answered by a `page.route` handler of the test, and a request
// no test answered fails the test. The specs pin what AuthModals.vue does *today*, so that the
// split of that file (J) can be checked against them; a behaviour that looks like a bug is
// recorded as it is and said so in the spec.

// The answers themselves live in fixtures.ts, typed and checked against the shared schemas.
export {
    CSRF_TOKEN,
    initAnswer,
    initRecoveryAnswer,
    initUser,
    NO_PREFERENCES,
    RECOVERY,
    sessionUser,
    SIGNED_IN,
} from './fixtures.js'
export type { SessionUser } from './fixtures.js'

export interface Recorded {
    method: string
    path: string
    body: unknown
}

export interface Api {
    /** Every request to a path that was answered through `answer`, in order. */
    readonly calls: Recorded[]
    /** The calls to one path, as `/api/<path>`. */
    callsTo: (path: string) => Recorded[]
    /**
     * Answer `/api/<path>` with a status and a JSON body, optionally after a delay, with a hook
     * that runs when the request arrives and for one method only (`mockContract` gives it).
     */
    answer: (
        path: string,
        status: number,
        body: unknown,
        options?: {
            delayMs?: number
            onRequest?: () => void
            method?: string
            /** Contract mocks use an exact pathname with this query-string rule. */
            queryMatch?: boolean | string
            /**
             * Answer only this many requests (of the method), then let the handlers registered
             * before take the path again: an error for one call over a success registered first.
             */
            times?: number
        },
    ) => Promise<void>
    /** From now on `main/init` says this user is signed in (null: nobody). */
    setSession: (user: SessionUser | null) => void
    /** Let requests nobody answered through with an empty 200 instead of failing the test. */
    ignoreOtherRequests: () => void
    /**
     * Another tab of the same browser: its \`main/init\` answers the session of \`setSession\`,
     * every other request an empty 200. The test answers its own paths on it with \`tab.route\`
     * (its calls are not in \`calls\`).
     */
    newTab: () => Promise<Page>
}

const recordOf = (request: Request): Recorded => {
    const raw = request.postData()
    let body: unknown = undefined
    if (raw !== null) {
        try {
            body = JSON.parse(raw)
        } catch {
            body = raw
        }
    }
    return { method: request.method(), path: new URL(request.url()).pathname, body }
}

/**
 * An anonymous visitor: `main/init` says "nobody is signed in" (401) and hands out the CSRF
 * token. Everything else under /api is the test's to answer; whatever it leaves unanswered is
 * collected, answered with a refused connection, and fails the test when it ends.
 */

export const test = base.extend<{ api: Api; authMethods: undefined }>({
    // Every sign-in page asks GET /auth/methods. Fixtures are lazy, so a test that
    // does not use `api` would get the preview server's 404 for it: this one is automatic. With
    // `api`, its own handler (registered after its catch-all) answers first.
    authMethods: [
        async ({ page }, use) => {
            await page.route(`**/${apiPrefix}/auth/methods`, async (route: Route) => {
                await route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: JSON.stringify(AUTH_METHODS),
                })
            })
            await use(undefined)
        },
        { auto: true },
    ],
    api: async ({ page }, use) => {
        const calls: Recorded[] = []
        const unanswered: string[] = []
        let session: SessionUser | null = null
        let lenient = false

        // Playwright runs the handler registered LAST first: the catch-all goes in first, so it
        // only sees what no other handler took (`route.fallback()` is not needed).
        await page.route(`**/${apiPrefix}/**`, async (route: Route) => {
            if (lenient) {
                await route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: JSON.stringify({ status: 'success' }),
                })
                return
            }
            unanswered.push(
                `${route.request().method()} ${new URL(route.request().url()).pathname}`,
            )
            await route.abort('connectionrefused')
        })
        await page.route(`**/${apiPrefix}/main/init`, async (route: Route) => {
            if (session !== null) {
                await route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: JSON.stringify(initAnswer(session)),
                })
                return
            }
            await route.fulfill({
                status: 401,
                contentType: 'application/json',
                body: JSON.stringify(INIT_ANONYMOUS),
            })
        })
        // The sign-in page asks for passkey options for the autofill (conditional UI);
        // a challenge nobody answers just waits. A test that signs in with a passkey answers it.
        await page.route(`**/${apiPrefix}/auth/passkey/options`, async (route: Route) => {
            await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify(PASSKEY_OPTIONS),
            })
        })
        // The sign-in page asks whether this browser holds a second step (after a
        // reload); none here. A test of the reload answers it.
        await page.route(`**/${apiPrefix}/auth/mfa/state`, async (route: Route) => {
            await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify(MFA_STATE_NONE),
            })
        })
        // The phone capabilities of the backend: sign-in by number and SMS. A test
        // that needs others (or a slow answer) answers the path itself; its handler runs first.
        await page.route(`**/${apiPrefix}/auth/methods`, async (route: Route) => {
            await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify(AUTH_METHODS),
            })
        })
        // Which social buttons the page shows: none.
        await page.route(`**/${apiPrefix}/auth/oauth/providers`, async (route: Route) => {
            await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify(NO_OAUTH_PROVIDERS),
            })
        })

        await use({
            calls,
            setSession: (user) => {
                session = user
            },
            ignoreOtherRequests: () => {
                lenient = true
            },
            newTab: async () => {
                const tab = await page.context().newPage()
                await tab.route(`**/${apiPrefix}/**`, async (route: Route) => {
                    await route.fulfill({
                        status: 200,
                        contentType: 'application/json',
                        body: JSON.stringify({ status: 'success' }),
                    })
                })
                await tab.route(`**/${apiPrefix}/main/init`, async (route: Route) => {
                    await route.fulfill({
                        status: session === null ? 401 : 200,
                        contentType: 'application/json',
                        body: JSON.stringify(
                            session === null ? INIT_ANONYMOUS : initAnswer(session),
                        ),
                    })
                })
                return tab
            },
            callsTo: (path) => calls.filter((call) => call.path === `/${apiPrefix}/${path}`),
            answer: async (path, status, body, options = {}) => {
                const routePath = `/${apiPrefix}/${path.replace(/^\/+/, '')}`
                const query = options.queryMatch
                let left = options.times ?? Number.POSITIVE_INFINITY
                const matcher =
                    query === undefined
                        ? `**${routePath}`
                        : (url: URL) => matchesContractUrl(url, routePath, query)
                await page.route(matcher, async (route: Route) => {
                    // Another method on the path is not this answer's: the handler before it takes it.
                    if (
                        options.method !== undefined &&
                        route.request().method() !== options.method
                    ) {
                        await route.fallback()
                        return
                    }
                    // Counted here, not with Playwright's `times`: a request of another method
                    // falls through above and must not use up the answer.
                    if (left <= 0) {
                        await route.fallback()
                        return
                    }
                    left -= 1
                    calls.push(recordOf(route.request()))
                    options.onRequest?.()
                    if (options.delayMs !== undefined) {
                        await new Promise((resolve) => setTimeout(resolve, options.delayMs))
                    }
                    await route.fulfill({
                        status,
                        contentType: 'application/json',
                        body: JSON.stringify(body),
                    })
                })
            },
        })

        expect(unanswered, 'requests no test answered').toEqual([])
    },
})

export { expect }

// feat-285 (T40): by role and name, not by the markup of AuthModalShell, so the shared UiModal
// can change that markup. Both dialogs exist hidden while closed (includeHidden). The register
// dialog is named "Create Account"; the login dialog's title changes with its step (sign in,
// reset password…), so it is the other one.
const REGISTER_TITLE = 'Create Account'
export const registerModal = (page: Page): Locator =>
    page.getByRole('dialog', { name: REGISTER_TITLE, includeHidden: true })
export const loginModal = (page: Page): Locator =>
    page.getByRole('dialog', { includeHidden: true }).filter({
        hasNot: page.getByRole('heading', { name: REGISTER_TITLE, includeHidden: true }),
    })

export async function openLogin(page: Page): Promise<Locator> {
    await page.goto('/')
    await page.getByRole('button', { name: 'Sign In' }).first().click()
    const modal = loginModal(page)
    await expect(modal.locator('#login-identifier')).toBeVisible()
    return modal
}

export async function openRegister(page: Page): Promise<Locator> {
    await page.goto('/')
    await page.getByRole('button', { name: 'Create Account' }).first().click()
    const modal = registerModal(page)
    await expect(modal.locator('#register-identifier')).toBeVisible()
    return modal
}

/** The error of the current step, above its form: the one alert of the dialog. */
export const formError = (modal: Locator): Locator => modal.getByRole('alert')
/**
 * A field-level error, by the id of its input: the element its `aria-describedby` names
 * (`<id>-error`), so the error is the one a screen reader reads with the field.
 */
export const fieldError = (modal: Locator, id: string): Locator =>
    modal.locator(`[id="${id}-error"]`)

/**
 * A real mouse click on the place of a (disabled) control. `locator.click()` waits for a disabled
 * control to become enabled and `{ force: true }` skips the checks; this one is what a user's
 * second click does: the pointer lands, the browser delivers nothing.
 */
export async function clickWhereItIs(page: Page, locator: Locator): Promise<void> {
    const box = await locator.boundingBox()
    expect(box, 'the control has a position').not.toBeNull()
    await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2)
}

/**
 * A hex colour as six lower-case digits. The production CSS minifier writes `#ffffff` as `#fff`,
 * so a custom property read from the page comes in either form; anything else fails the test.
 */
export function longHex(hex: string): string {
    const value = hex.trim().toLowerCase()
    if (/^#[0-9a-f]{6}$/.test(value)) return value
    expect(value, 'a hex colour').toMatch(/^#[0-9a-f]{3}$/)
    return value.replace(/[0-9a-f]/g, (digit) => digit + digit)
}

/** A hex colour (three or six digits) as the `rgb(…)` that computed styles report. */
export const hexRgb = (hex: string): string => {
    const long = longHex(hex)
    return `rgb(${[1, 3, 5].map((i) => parseInt(long.slice(i, i + 2), 16)).join(', ')})`
}
