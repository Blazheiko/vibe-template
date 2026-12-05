import { expect, NO_PREFERENCES, test } from './support.js'
import type { Locator, Page, Route } from '@playwright/test'

// feat-293 (Р1): every page scrolls in `.app-main` under the header; the support chat and the
// admin area scroll themselves. Back and Forward bring the position of `.app-main` back.

const USER = { id: '1', name: 'Jane', email: 'jane@example.com', role: 'user' }
const withFont = (fontSize: number | null) => ({
    ...USER,
    preferences: { ...NO_PREFERENCES, fontSize },
})

const VIEWPORTS = [
    { width: 1280, height: 800 },
    { width: 375, height: 667 },
]
const FONTS = [16, 20]

const main = (page: Page): Locator => page.getByTestId('app-main')
const scrollTopOf = (locator: Locator): Promise<number> =>
    locator.evaluate((element) => element.scrollTop)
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

const json = (route: Route, body: unknown) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })

test.describe('page scrolling', () => {
    test.use({ locale: 'en-GB' })

    test.beforeEach(async ({ page, api }) => {
        await acceptAiDisclosure(page)
        api.ignoreOtherRequests()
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
                await expect(last).toBeAttached()

                await main(page).evaluate((element) => {
                    element.scrollTop = element.scrollHeight
                })
                await expect(last).toBeInViewport()
                const header = await page.locator('.app-header').boundingBox()
                expect(header?.y).toBe(0)
            })
        }
    }

    test('/account#sessions opens at the section, its top not under the header', async ({
        page,
        api,
    }) => {
        await page.setViewportSize({ width: 375, height: 667 })
        api.setSession(USER)
        await page.goto('/account#sessions')

        const section = page.locator('#sessions')
        await expect(section).toBeInViewport()
        await expect.poll(() => scrollTopOf(main(page))).toBeGreaterThan(0)
        const header = await page.locator('.app-header').boundingBox()
        const box = await section.boundingBox()
        expect(box!.y).toBeGreaterThanOrEqual(header!.y + header!.height)
    })

    for (const viewport of VIEWPORTS) {
        test(`/support: the input stays in the window, only the chat scrolls (${String(viewport.width)})`, async ({
            page,
            api,
        }) => {
            await page.setViewportSize(viewport)
            api.setSession(USER)
            const data = Array.from({ length: 30 }, (_, index) => ({
                id: String(index + 1),
                role: index % 2 === 0 ? 'user' : 'assistant',
                content: `Message number ${String(index + 1)} with some words to fill a line.`,
                screenshots: null,
                createdAt: '2026-11-20T10:00:00.000Z',
            }))
            await api.answer('support/chat/history**', 200, { status: 'ok', data, hasMore: false })
            await page.goto('/support')
            await expect(page.getByText('Message number 30')).toBeVisible()

            const input = page.locator('.support-view textarea')
            const box = await input.boundingBox()
            expect(box).not.toBeNull()
            expect(box!.y).toBeGreaterThanOrEqual(0)
            expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height)
            expect(await overflows(main(page))).toBe(false)
            expect(await overflows(page.locator('.support-messages'))).toBe(true)
        })
    }

    test('/terms: a short page does not scroll', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 800 })
        await page.goto('/terms')
        await expect(page.locator('.static-view')).toBeVisible()
        const sizes = await main(page).evaluate((element) => ({
            scroll: element.scrollHeight,
            client: element.clientHeight,
        }))
        expect(sizes.scroll).toBe(sizes.client)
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

    /** The history answers by `before`; `head` is what its first page says now. */
    const serve = async (page: Page, state: { head: ReturnType<typeof notification>[] }) => {
        await page.route('**/api/notifications?**', async (route) => {
            const url = new URL(route.request().url())
            const before = url.searchParams.get('before')
            const limit = url.searchParams.get('limit')
            if (limit === '10') {
                await json(route, {
                    status: 'success',
                    items: state.head.slice(0, 10),
                    next: null,
                    unreadCount: 3,
                })
                return
            }
            if (url.searchParams.get('unread') === '1') {
                await json(route, {
                    status: 'success',
                    items: [notification(5)],
                    next: null,
                    unreadCount: 1,
                })
                return
            }
            await json(
                route,
                before === '81'
                    ? { status: 'success', items: range(80, 61), next: null, unreadCount: 3 }
                    : { status: 'success', items: state.head, next: '81', unreadCount: 3 },
            )
        })
    }

    test.beforeEach(async ({ page, api }) => {
        await acceptAiDisclosure(page)
        api.ignoreOtherRequests()
        api.setSession(USER)
        await api.answer('notifications/unread-count', 200, { status: 'success', unreadCount: 3 })
        await api.answer('notifications/*/read', 200, {
            status: 'success',
            link: '/account',
            unreadCount: 2,
        })
    })

    test('`.app-main` scrolls, "show more" is reachable and keeps the position', async ({
        page,
    }) => {
        await serve(page, { head: range(100, 81) })
        await page.goto('/notifications')
        await expect(page.getByTestId('notification-81')).toBeAttached()
        expect(await overflows(main(page))).toBe(true)

        await page.getByTestId('notifications-list').hover()
        const more = page.getByTestId('notifications-more')
        // Firefox moves a few hundred pixels per wheel event, however large the delta, and
        // scrolls smoothly: wheel until the button shows, as a person would.
        await expect(async () => {
            await page.mouse.wheel(0, 5000)
            await expect(more).toBeInViewport({ timeout: 1000 })
        }).toPass()
        const before = await scrollTopOf(main(page))
        expect(before).toBeGreaterThan(0)

        await more.click()
        await expect(page.getByTestId('notification-61')).toBeAttached()
        expect(Math.abs((await scrollTopOf(main(page))) - before)).toBeLessThanOrEqual(10)
    })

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
        const saved = await scrollTopOf(main(page))
        expect(saved).toBeGreaterThan(100)

        await target.click()
        await page.waitForURL((url) => url.pathname === '/account')
        await page.goBack()
        await page.waitForURL((url) => url.pathname === '/notifications')

        await expect
            .poll(async () => Math.abs((await scrollTopOf(main(page))) - saved))
            .toBeLessThanOrEqual(10)
    })

    test('Back below the first page: the second page stays, a new one comes on top', async ({
        page,
    }) => {
        const state = { head: range(100, 81) }
        await serve(page, state)
        await page.goto('/notifications')
        await page.getByTestId('notifications-more').click()
        const target = page.getByTestId('notification-68')
        await target.scrollIntoViewIfNeeded()
        const offset = async () => {
            const [box, area] = await Promise.all([target.boundingBox(), main(page).boundingBox()])
            return box!.y - area!.y
        }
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
        // Answers any page of `all` (newest first) by `before`, 20 at a time.
        const state = { all: range(100, 41) }
        await page.route('**/api/notifications?**', async (route) => {
            const url = new URL(route.request().url())
            const before = url.searchParams.get('before')
            const limit = Number(url.searchParams.get('limit') ?? '20')
            const below =
                before === null
                    ? state.all
                    : state.all.filter((item) => BigInt(item.id) < BigInt(before))
            const items = below.slice(0, limit)
            const next = below.length > limit ? (items.at(-1)?.id ?? null) : null
            await json(route, { status: 'success', items, next, unreadCount: 3 })
        })
        await page.goto('/notifications')
        await page.getByTestId('notifications-more').click()
        const target = page.getByTestId('notification-68')
        await target.scrollIntoViewIfNeeded()
        const offset = async () => {
            const [box, area] = await Promise.all([target.boundingBox(), main(page).boundingBox()])
            return box!.y - area!.y
        }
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
            const before = url.searchParams.get('before')
            const limit = Number(url.searchParams.get('limit') ?? '20')
            const below =
                before === null
                    ? state.all
                    : state.all.filter((item) => BigInt(item.id) < BigInt(before))
            const items = below.slice(0, limit)
            const next = below.length > limit ? (items.at(-1)?.id ?? null) : null
            await json(route, { status: 'success', items, next, unreadCount: 3 })
        })
        await page.goto('/notifications')
        await page.getByTestId('notifications-more').click()
        const target = page.getByTestId('notification-68')
        await target.scrollIntoViewIfNeeded()
        const offset = async () => {
            const [box, area] = await Promise.all([target.boundingBox(), main(page).boundingBox()])
            return box!.y - area!.y
        }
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
