import { notificationContracts, supportContracts } from 'shared/contracts'
import { mockContract } from './mock-contract.js'
import { moduleInstalled, notInstalled } from './modules.js'
import { clickWhereItIs, expect, NO_PREFERENCES, sessionUser, test } from './support.js'
import { accountSection, appHeader } from './locators.js'
import type { Locator, Page, Route } from '@playwright/test'

import { ACCOUNT_DATA_DELAY_MS, accountLoaded, LANDINGS, serveAccount } from './account-fakes.js'
import {
    anchorTop,
    hasScrollAnchoring,
    scrollTo,
    scrollY,
    settle,
    topOf,
    wheel,
    windowOverflows,
} from './scroll-helpers.js'

// Every page scrolls in the window under a sticky header; the support
// chat and the admin area scroll themselves. Back and Forward bring the position of the window
// back: the coordinate in every engine; the same row on screen after rows were inserted above
// it only where the engine has scroll anchoring.

/** The visible row is scroll anchoring's job, not the router's; recorded as a limitation. */
const NO_ANCHORING =
    'no scroll anchoring in this engine: the router guarantees the coordinate, not the row ' +
    '(docs/plan/window-scroll-plan.md, Р5)'

const USER = sessionUser({ id: '1', name: 'Jane', email: 'jane@example.com', role: 'user' })
const withFont = (fontSize: number | null) => ({
    ...USER,
    preferences: { ...NO_PREFERENCES, fontSize },
})

/** T9, measured: where `/account` scrolled to 800 is after `page.reload()`, per engine. */
const AFTER_RELOAD = { chromium: 0, firefox: 0, webkit: 800 }

const VIEWPORTS = [
    { width: 1280, height: 800 },
    { width: 375, height: 667 },
]
const FONTS = [16, 20]

const overflows = (locator: Locator): Promise<boolean> =>
    locator.evaluate((element) => element.scrollHeight - element.clientHeight > 1)

const notification = (id: number, over: Record<string, unknown> = {}) => ({
    id: String(id),
    kind: 'security.new_sign_in',
    category: 'security',
    params: { device: 'Firefox on Linux' },
    link: '/account',
    createdAt: new Date(Date.now() - 60_000).toISOString(),
    readAt: null,
    ...over,
})
const range = (from: number, to: number) =>
    Array.from({ length: from - to + 1 }, (_, index) => notification(from - index))

/** The AI disclosure banner sits over the bottom of the page; accepted, it is not shown. */
const acceptAiDisclosure = (page: Page) =>
    page.addInitScript((id) => {
        localStorage.setItem(`ai_disclosure_accepted:${id}`, 'true')
    }, USER.id)

/** How far the window can scroll. */
const scrollRange = (page: Page): Promise<number> =>
    page.evaluate<number>('document.documentElement.scrollHeight - innerHeight')

const json = (route: Route, body: unknown) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })

test.describe('page scrolling', () => {
    test.use({ locale: 'en-GB' })

    test.beforeEach(async ({ page, api }) => {
        await acceptAiDisclosure(page)
        api.ignoreOtherRequests()
        await serveAccount(api)
    })

    for (const viewport of VIEWPORTS) {
        for (const fontSize of FONTS) {
            test(`/account scrolls to its last section under a fixed header (${String(viewport.width)}×${String(viewport.height)}, ${String(fontSize)}px)`, async ({
                page,
                api,
            }) => {
                await page.setViewportSize(viewport)
                api.setSession(withFont(fontSize))
                await page.goto('/account')
                const last = page.getByTestId('notification-preferences')
                await accountLoaded(page)

                await scrollTo(page, 100_000)
                await expect(last).toBeInViewport()
                expect(await scrollY(page)).toBeGreaterThan(0)
                const header = await appHeader(page).boundingBox()
                expect(header?.y).toBe(0)
            })
        }
    }

    // The router lands on the fragment once and holds it there while the sections
    // above it grow with their data: with the answers at once (the same frame as the landing,
    // where Firefox's scroll anchoring does not always compensate) and 600 ms late.
    for (const viewport of VIEWPORTS) {
        for (const { when, delayMs } of LANDINGS) {
            test(`/account#sessions opens at the section, its top under the header (${String(viewport.width)}, ${when})`, async ({
                page,
                api,
            }) => {
                await page.setViewportSize(viewport)
                api.setSession(USER)
                await serveAccount(api, { delayMs })
                await page.goto('/account#sessions')
                const section = accountSection(page, 'Active sessions')
                await expect(section).toBeInViewport()
                await accountLoaded(page)

                await expect.poll(() => scrollY(page)).toBeGreaterThan(0)
                const top = await anchorTop(page)
                await expect
                    .poll(async () => Math.abs((await topOf(section)) - top))
                    .toBeLessThanOrEqual(2)
                const header = await appHeader(page).boundingBox()
                const box = await section.boundingBox()
                expect(box!.y).toBeGreaterThanOrEqual(header!.y + header!.height)
            })
        }
    }

    // Р4 (T9): a reload brings the position back only where the engine keeps what vue-router
    // writes into history.state on `pagehide` (WebKit); Chromium and Firefox in Playwright drop
    // it, and the page starts at the top. Measured, not a guarantee of the template: recorded in
    // feature-state/feat-350/progress.md and the scroll documentation.
    test('/account after a reload: WebKit brings the position back, Chromium and Firefox start at the top', async ({
        page,
        api,
        browserName,
    }) => {
        await page.setViewportSize({ width: 1280, height: 800 })
        api.setSession(USER)
        await page.goto('/account')
        await accountLoaded(page)
        await scrollTo(page, 800)
        await expect.poll(() => scrollY(page)).toBe(800)

        await page.reload()
        await accountLoaded(page)
        await settle(page)
        await expect.poll(() => scrollY(page)).toBe(AFTER_RELOAD[browserName])
    })

    // feat-350 (owner decision 2026-12-05): Back to `/account` lands at the saved coordinate
    // after every section has its data, not where scroll anchoring leaves it when the sections
    // above change height. The data comes late on every visit, so after Back the sections are
    // still loading when the router restores the position (AccountSection `busy`).
    const SCROLLED = [
        {
            name: 'mid-page, scrolled to 1000',
            scroll: (page: Page) => scrollTo(page, 1000),
        },
        {
            name: 'at the bottom through #notifications',
            scroll: async (page: Page) => {
                await page.locator('.account-nav__link[href="#notifications"]').click()
                await expect(page).toHaveURL(/#notifications$/)
                await expect
                    .poll(async () => (await scrollRange(page)) - (await scrollY(page)))
                    .toBe(0)
            },
        },
    ]
    for (const { name, scroll } of SCROLLED) {
        test(`Back to /account (${name}): the saved position once the late data has come`, async ({
            page,
            api,
        }) => {
            test.skip(
                !moduleInstalled('support'),
                notInstalled('support', 'the page it leaves for is the support chat'),
            )
            await page.setViewportSize({ width: 1280, height: 800 })
            api.setSession(USER)
            await serveAccount(api, { delayMs: ACCOUNT_DATA_DELAY_MS })
            await mockContract(
                api,
                supportContracts.history,
                { status: 'success', items: [], nextCursor: null },
                { query: 'optional' },
            )
            await page.goto('/account')
            await accountLoaded(page)
            await scroll(page)
            await settle(page)
            const saved = await scrollY(page)
            expect(saved).toBeGreaterThan(800)

            // A real click where the link is: `locator.click()` scrolls the window first.
            await clickWhereItIs(
                page,
                appHeader(page).getByRole('link', { name: 'Support' }).first(),
            )
            await page.waitForURL((url) => url.pathname === '/support')
            await page.goBack()
            await page.waitForURL((url) => url.pathname === '/account')
            await accountLoaded(page)
            await settle(page)

            expect(Math.abs((await scrollY(page)) - saved)).toBeLessThanOrEqual(10)
        })
    }

    for (const viewport of VIEWPORTS) {
        test(`/support: the input stays in the window, only the chat scrolls (${String(viewport.width)})`, async ({
            page,
            api,
        }) => {
            test.skip(
                !moduleInstalled('support'),
                notInstalled('support', 'the support chat is the support module'),
            )
            await page.setViewportSize(viewport)
            api.setSession(USER)
            const data = Array.from({ length: 30 }, (_, index) => ({
                id: String(index + 1),
                role: index % 2 === 0 ? ('user' as const) : ('assistant' as const),
                content: `Message number ${String(index + 1)} with some words to fill a line.`,
                screenshots: null,
                createdAt: '2026-11-20T10:00:00.000Z',
            }))
            await mockContract(
                api,
                supportContracts.history,
                { status: 'success', items: data, nextCursor: null },
                { query: 'optional' },
            )
            await page.goto('/support')
            await expect(page.getByText('Message number 30')).toBeVisible()

            const input = page.locator('.support-view textarea')
            const box = await input.boundingBox()
            expect(box).not.toBeNull()
            expect(box!.y).toBeGreaterThanOrEqual(0)
            expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height)
            const chat = page.locator('.support-messages')
            expect(await overflows(chat)).toBe(true)
            expect(await windowOverflows(page)).toBe(false)

            // Scrolling the chat moves the chat, not the window.
            const scrollTopOf = () => chat.evaluate((element) => element.scrollTop)
            const start = await scrollTopOf()
            await chat.hover()
            await expect(async () => {
                await wheel(page, -600)
                expect(await scrollTopOf()).toBeLessThan(start)
            }).toPass()
            expect(await scrollY(page)).toBe(0)
            await scrollTo(page, 100_000)
            expect(await scrollY(page)).toBe(0)
            await expect(input).toBeInViewport()
        })
    }

    test('/terms: a short page does not scroll', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 800 })
        await page.goto('/terms')
        await expect(page.locator('.static-view')).toBeVisible()
        expect(await windowOverflows(page)).toBe(false)
    })

    for (const path of ['/', '/login']) {
        test(`${path} at 375×667 with a 20px font: the sign-in buttons are reachable`, async ({
            page,
        }) => {
            await page.setViewportSize({ width: 375, height: 667 })
            await page.addInitScript(() => {
                localStorage.setItem('fontSize', '20')
            })
            await page.goto(path)
            await expect(page.locator('html')).toHaveAttribute('style', /font-size: 20px/)

            const scope = path === '/login' ? page.getByRole('dialog') : page
            const buttons =
                path === '/login'
                    ? [scope.getByRole('button', { name: 'Sign In', exact: true })]
                    : [
                          page.getByRole('button', { name: 'Sign In' }).first(),
                          page.getByRole('button', { name: 'Create Account' }).first(),
                      ]
            for (const button of buttons) {
                await button.scrollIntoViewIfNeeded()
                await expect(button).toBeInViewport({ ratio: 1 })
            }
        })
    }
})

test.describe('the notification history scrolls with the page', () => {
    test.use({ locale: 'en-GB', viewport: { width: 375, height: 667 } })

    /** The history answers by `cursor`; `head` is what its first page says now. */
    const serve = async (page: Page, state: { head: ReturnType<typeof notification>[] }) => {
        await page.route('**/api/notifications?**', async (route) => {
            const url = new URL(route.request().url())
            const cursor = url.searchParams.get('cursor')
            const limit = url.searchParams.get('limit')
            if (limit === '10') {
                await json(route, {
                    status: 'success',
                    items: state.head.slice(0, 10),
                    nextCursor: null,
                    unreadCount: 3,
                })
                return
            }
            if (url.searchParams.get('unread') === '1') {
                await json(route, {
                    status: 'success',
                    items: [notification(5)],
                    nextCursor: null,
                    unreadCount: 1,
                })
                return
            }
            await json(
                route,
                cursor === '81'
                    ? { status: 'success', items: range(80, 61), nextCursor: null, unreadCount: 3 }
                    : { status: 'success', items: state.head, nextCursor: '81', unreadCount: 3 },
            )
        })
    }

    test.beforeEach(async ({ page, api }) => {
        await acceptAiDisclosure(page)
        api.ignoreOtherRequests()
        api.setSession(USER)
        await serveAccount(api)
        await mockContract(api, notificationContracts.unreadCount, {
            status: 'success',
            unreadCount: 3,
        })
        // Any notification: the path of the contract with a glob in place of its id.
        await mockContract(
            api,
            notificationContracts.markRead,
            { status: 'success', link: '/account', unreadCount: 2 },
            { params: { id: '*' } },
        )
    })

    test('the window scrolls, "show more" is reachable and keeps the position', async ({
        page,
    }) => {
        await serve(page, { head: range(100, 81) })
        await page.goto('/notifications')
        await expect(page.getByTestId('notification-81')).toBeAttached()
        expect(await windowOverflows(page)).toBe(true)

        await page.getByTestId('notifications-list').hover()
        const more = page.getByTestId('notifications-more')
        // Firefox moves a few hundred pixels per wheel event, however large the delta, and
        // scrolls smoothly: wheel until the button shows, as a person would.
        await expect(async () => {
            await wheel(page, 5000)
            await expect(more).toBeInViewport({ timeout: 1000 })
        }).toPass()
        const before = await scrollY(page)
        expect(before).toBeGreaterThan(0)

        await more.click()
        await expect(page.getByTestId('notification-61')).toBeAttached()
        expect(Math.abs((await scrollY(page)) - before)).toBeLessThanOrEqual(10)
    })

    // The coordinate, in every engine: no rows are inserted meanwhile.
    test('Back from a notification restores the position within the first page', async ({
        page,
    }) => {
        await serve(page, { head: range(100, 81) })
        await page.goto('/notifications')
        await expect(page.getByTestId('notification-81')).toBeAttached()
        // Scrolled to the middle first, so the click below does not scroll again.
        const target = page.getByTestId('notification-90')
        await target.evaluate((element) => {
            element.scrollIntoView({ block: 'center' })
        })
        const saved = await scrollY(page)
        expect(saved).toBeGreaterThan(100)

        await target.click()
        await page.waitForURL((url) => url.pathname === '/account')
        await page.goBack()
        await page.waitForURL((url) => url.pathname === '/notifications')

        await expect
            .poll(async () => Math.abs((await scrollY(page)) - saved))
            .toBeLessThanOrEqual(10)
    })

    // The user scrolling while Back still waits for the data takes over; the data coming
    // later does not move the window to the saved position.
    test('Back with the data late: scrolling by hand before it comes, the window stays', async ({
        page,
    }) => {
        const state = { hold: false }
        let release: () => void = () => undefined
        const late = new Promise<void>((done) => {
            release = done
        })
        await page.route('**/api/notifications?**', async (route) => {
            if (state.hold) await late
            await json(route, {
                status: 'success',
                items: range(100, 81),
                nextCursor: null,
                unreadCount: 3,
            })
        })
        await page.goto('/notifications')
        await expect(page.getByTestId('notification-81')).toBeAttached()
        const target = page.getByTestId('notification-90')
        await target.evaluate((element) => {
            element.scrollIntoView({ block: 'center' })
        })
        const saved = await scrollY(page)
        expect(saved).toBeGreaterThan(300)

        await target.click()
        await page.waitForURL((url) => url.pathname === '/account')
        // Not reloaded while its sections still load (WebKit: "Frame load interrupted").
        await accountLoaded(page)
        // A reload empties the list kept in memory, so Back has to wait for the data; the
        // position of the entry is still in history.state.
        await page.reload()
        await accountLoaded(page)
        state.hold = true
        await page.goBack()
        await page.waitForURL((url) => url.pathname === '/notifications')
        await expect(page.getByTestId('notifications-loading')).toBeAttached()

        await page.mouse.move(187, 300)
        await wheel(page, 100)
        await settle(page)
        const byHand = await scrollY(page)
        release()
        await expect(page.getByTestId('notification-81')).toBeAttached()
        await settle(page)

        expect(Math.abs((await scrollY(page)) - byHand)).toBeLessThanOrEqual(10)
        expect(saved - (await scrollY(page))).toBeGreaterThan(200)
    })

    test('Back below the first page: the second page stays, a new one comes on top', async ({
        page,
    }) => {
        const state = { head: range(100, 81) }
        await serve(page, state)
        await page.goto('/notifications')
        // The same row on screen after rows were inserted above it.
        test.skip(!(await hasScrollAnchoring(page)), NO_ANCHORING)
        await page.getByTestId('notifications-more').click()
        const target = page.getByTestId('notification-68')
        await target.scrollIntoViewIfNeeded()
        // The distance of the row from the top of the window.
        const offset = async () => (await target.boundingBox())!.y
        const before = await offset()

        // Meanwhile a new notification arrives.
        state.head = [notification(101), ...range(100, 82)]
        await target.click()
        await page.waitForURL((url) => url.pathname === '/account')
        await page.goBack()
        await page.waitForURL((url) => url.pathname === '/notifications')

        await expect(page.getByTestId('notification-101')).toBeAttached()
        await expect(page.getByTestId('notification-61')).toBeAttached()
        const list = page
            .getByTestId('notifications-list')
            .locator('[data-testid^="notification-"]')
        await expect(list.first()).toHaveAttribute('data-testid', 'notification-101')
        await expect.poll(async () => Math.abs((await offset()) - before)).toBeLessThanOrEqual(10)
    })

    // Second review of feat-306 (spec US 6): a full page of new ones arrives meanwhile, so the
    // first page read again does not reach the list; the pages after it close the gap.
    test('Back below the first page after a full page of new ones: the list and position stay', async ({
        page,
    }) => {
        // Answers any page of `all` (newest first) by `cursor`, 20 at a time.
        const state = { all: range(100, 41) }
        await page.route('**/api/notifications?**', async (route) => {
            const url = new URL(route.request().url())
            const cursor = url.searchParams.get('cursor')
            const limit = Number(url.searchParams.get('limit') ?? '20')
            const below =
                cursor === null
                    ? state.all
                    : state.all.filter((item) => BigInt(item.id) < BigInt(cursor))
            const items = below.slice(0, limit)
            const next = below.length > limit ? (items.at(-1)?.id ?? null) : null
            await json(route, { status: 'success', items, nextCursor: next, unreadCount: 3 })
        })
        await page.goto('/notifications')
        // The same row on screen after rows were inserted above it.
        test.skip(!(await hasScrollAnchoring(page)), NO_ANCHORING)
        await page.getByTestId('notifications-more').click()
        const target = page.getByTestId('notification-68')
        await target.scrollIntoViewIfNeeded()
        // The distance of the row from the top of the window.
        const offset = async () => (await target.boundingBox())!.y
        const before = await offset()

        // Meanwhile 20 new notifications arrive: the first page is all new.
        state.all = range(120, 41)
        await target.click()
        await page.waitForURL((url) => url.pathname === '/account')
        await page.goBack()
        await page.waitForURL((url) => url.pathname === '/notifications')

        await expect(page.getByTestId('notification-120')).toBeAttached()
        await expect(page.getByTestId('notification-61')).toBeAttached()
        const list = page
            .getByTestId('notifications-list')
            .locator('[data-testid^="notification-"]')
        await expect(list.first()).toHaveAttribute('data-testid', 'notification-120')
        await expect(list).toHaveCount(60)
        await expect.poll(async () => Math.abs((await offset()) - before)).toBeLessThanOrEqual(10)
    })

    // feat-310 (third review, item 2): more new ones than a read again fetches (130 > 6 pages of
    // 20). The loaded rows stay below a gap marker in the same list, keep their DOM nodes, and
    // the browser's scroll anchoring holds the position; "show missed" fills the gap.
    test('Back below the first page after 130 new ones: a gap, and the position stays', async ({
        page,
    }) => {
        const state = { all: range(100, 41) }
        await page.route('**/api/notifications?**', async (route) => {
            const url = new URL(route.request().url())
            const cursor = url.searchParams.get('cursor')
            const limit = Number(url.searchParams.get('limit') ?? '20')
            const below =
                cursor === null
                    ? state.all
                    : state.all.filter((item) => BigInt(item.id) < BigInt(cursor))
            const items = below.slice(0, limit)
            const next = below.length > limit ? (items.at(-1)?.id ?? null) : null
            await json(route, { status: 'success', items, nextCursor: next, unreadCount: 3 })
        })
        await page.goto('/notifications')
        // The same row on screen after rows were inserted above it.
        test.skip(!(await hasScrollAnchoring(page)), NO_ANCHORING)
        await page.getByTestId('notifications-more').click()
        const target = page.getByTestId('notification-68')
        await target.scrollIntoViewIfNeeded()
        // The distance of the row from the top of the window.
        const offset = async () => (await target.boundingBox())!.y
        const before = await offset()

        // 230..101 arrive; a read again fetches 230..111 and leaves 110..101 as a gap.
        state.all = range(230, 41)
        await target.click()
        await page.waitForURL((url) => url.pathname === '/account')
        await page.goBack()
        await page.waitForURL((url) => url.pathname === '/notifications')

        await expect(page.getByTestId('notification-230')).toBeAttached()
        const gap = page.getByTestId('notifications-gap')
        await expect(gap).toBeAttached()
        await expect(page.getByTestId('notification-61')).toBeAttached()
        await expect(page.getByTestId('notification-110')).toHaveCount(0)
        await expect.poll(async () => Math.abs((await offset()) - before)).toBeLessThanOrEqual(10)

        await page.getByTestId('notifications-gap-fill').click()
        await expect(page.getByTestId('notification-101')).toBeAttached()
        await expect(gap).toHaveCount(0)
        const list = page
            .getByTestId('notifications-list')
            .locator('[data-testid^="notification-"]')
        await expect(list).toHaveCount(170)
    })

    test('"Unread only" still replaces the whole list', async ({ page }) => {
        await serve(page, { head: range(100, 81) })
        await page.goto('/notifications')
        await page.getByTestId('notifications-more').click()
        await expect(page.getByTestId('notification-61')).toBeAttached()

        await page.getByTestId('notifications-tab-unread').click()
        await expect(page.getByTestId('notification-5')).toBeVisible()
        await expect(page.getByTestId('notification-61')).toHaveCount(0)
        await expect(page.getByTestId('notification-100')).toHaveCount(0)
    })
})
