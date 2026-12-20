import type { Locator, Page } from '@playwright/test'
import { adminContracts, knowledgeBaseContracts } from 'shared/contracts'
import type {
    AdminOnlineHistoryListItem,
    AdminUserListItem,
    AuditEvent,
    SupportKnowledgeBaseItem,
} from 'shared/responses'

import { mockContract, type Wire } from './mock-contract.js'
import { moduleInstalled } from './modules.js'
import { scrollY } from './scroll-helpers.js'
import { expect, sessionUser, test, type Api } from './support.js'

/** The e2e tsconfig has no DOM lib: the browser global, typed. */
interface StyleReader {
    getComputedStyle: (element: unknown) => {
        paddingTop: string
        paddingLeft: string
        fontSize: string
    }
}

// feat-301 (story 62): the admin tables share one density, keep their column headers on screen
// while the rows scroll, and show roles and statuses as badges.

/** The knowledge base is a page of the `support` module. */
const KB = moduleInstalled('support')

const ADMIN = sessionUser({ id: '1', name: 'Admin', email: 'admin@example.test', role: 'admin' })
const ROLES = ['user', 'support_operator', 'kb_editor', 'user_admin', 'admin'] as const

const user = (id: number): Wire<AdminUserListItem> => ({
    id: String(id),
    name: `User ${String(id)}`,
    email: `user-${String(id)}@example.test`,
    registeredAt: '2026-11-10T10:00:00.000Z',
    role: ROLES[id % ROLES.length] ?? 'user',
    emailVerified: true,
})

const record = (id: number): Wire<AdminOnlineHistoryListItem> => ({
    id: String(id),
    userId: String(id),
    name: `User ${String(id)}`,
    email: `user-${String(id)}@example.test`,
    appType: 'web',
    connectedAt: '2026-11-10T10:00:00.000Z',
    disconnectedAt: '2026-11-10T10:05:00.000Z',
    connectionDurationMs: 300_000,
    closeCode: 1000,
    isFirstConnection: id === 1,
    isLastConnection: id === 2 ? null : false,
    userAgent: null,
    ipAddress: null,
})

const ARTICLE: Wire<SupportKnowledgeBaseItem> = {
    id: 'kb1',
    title: 'Resetting a password',
    content: 'Open the sign-in page…',
    category: 'account',
    isActive: true,
    hasScreenshot: false,
    screenshotKey: null,
    embeddingIndexed: false,
    createdAt: '2026-11-20T10:00:00.000Z',
    updatedAt: '2026-11-20T10:00:00.000Z',
}

const EVENT: Wire<AuditEvent> = {
    id: '1',
    occurredAt: '2026-11-20T10:00:00.000000Z',
    action: 'kb.article.updated',
    group: 'kb',
    actor: {
        kind: 'user',
        userId: '1',
        name: 'Admin',
        deleted: false,
        role: 'admin',
        proof: null,
        source: null,
    },
    target: { type: 'kb_article', id: '9' },
    targetUser: null,
    requestId: null,
    changes: null,
    metadata: null,
}

async function serve(api: Api): Promise<void> {
    api.setSession(ADMIN)
    api.ignoreOtherRequests()
    const users = Array.from({ length: 40 }, (_, index) => user(index + 1))
    await mockContract(
        api,
        adminContracts.users,
        { status: 'success', items: users, total: 40, nextCursor: null },
        { query: true },
    )
    await mockContract(
        api,
        adminContracts.onlineHistory,
        { status: 'success', items: [record(1), record(2), record(3)], total: 3, nextCursor: null },
        { query: true },
    )
    // The knowledge base is a page of the support module; its contract is in the base.
    await mockContract(
        api,
        knowledgeBaseContracts.list,
        { status: 'ok', data: [ARTICLE], total: 1 },
        { query: 'optional' },
    )
    await mockContract(api, knowledgeBaseContracts.initStatus, { status: 'ok' })
    await mockContract(
        api,
        adminContracts.auditEvents,
        { status: 'success', items: [EVENT], nextCursor: null },
        { query: 'optional' },
    )
}

/** The padding and font size of a body cell and a header cell of the page's table. */
async function density(page: Page): Promise<string> {
    const table = page.locator('main table').first()
    const read = (cell: Locator) =>
        cell.evaluate((element) => {
            const style = (globalThis as unknown as StyleReader).getComputedStyle(element)
            return `${style.paddingTop} ${style.paddingLeft} ${style.fontSize}`
        })
    return `${await read(table.locator('th').first())} | ${await read(table.locator('td').first())}`
}

test.describe('admin tables', () => {
    test.use({ locale: 'en-GB', viewport: { width: 1280, height: 800 } })

    test('the column headers stay on screen while the user list scrolls', async ({ page, api }) => {
        await serve(api)
        await page.goto('/admin/users')
        const last = page.getByRole('cell', { name: 'user-40@example.test', exact: true })
        await last.scrollIntoViewIfNeeded()
        await expect(last).toBeInViewport()

        const header = page.getByRole('columnheader', { name: 'Email' })
        await expect(header).toBeInViewport()
        // Nothing (a row) is drawn over the header.
        const box = await header.boundingBox()
        expect(box).not.toBeNull()
        const onTop = await header.evaluate(
            (element, point) => {
                const doc = (
                    globalThis as unknown as {
                        document: { elementFromPoint: (x: number, y: number) => unknown }
                    }
                ).document
                const hit = doc.elementFromPoint(point.x, point.y)
                return hit !== null && element.contains(hit as typeof element)
            },
            { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 },
        )
        expect(onTop).toBe(true)
        // The table scrolls in the admin area, the window does not.
        expect(await scrollY(page)).toBe(0)
        // The page header and the sidebar did not move.
        await expect(page.getByRole('heading', { level: 1, name: 'Users' })).toBeInViewport()
        await expect(page.locator('.admin-sidebar')).toBeInViewport()
    })

    test('roles are badges in the user list', async ({ page, api }) => {
        await serve(api)
        await page.goto('/admin/users')
        const row = page.getByRole('row', { name: /user-4@example\.test/ })
        await expect(row.locator('.ui-badge', { hasText: 'Administrator' })).toBeVisible()
        const userRow = page.getByRole('row', { name: /user-1@example\.test/ })
        await expect(userRow.locator('.ui-badge', { hasText: 'Support operator' })).toBeVisible()
    })

    test('statuses are badges in the history', async ({ page, api }) => {
        await serve(api)
        await page.goto('/admin/history-online')
        const first = page.getByRole('row', { name: /user-1@example\.test/ })
        await expect(first.locator('.ui-badge', { hasText: 'Yes' })).toBeVisible()
    })

    test('statuses are badges in the knowledge base', async ({ page, api }) => {
        test.skip(!KB, 'the knowledge base is a page of the support module')
        await serve(api)
        await page.goto('/admin/knowledge-base')
        const article = page.getByRole('row', { name: /Resetting a password/ })
        await expect(article.locator('.ui-badge', { hasText: 'Yes' })).toBeVisible()
        await expect(article.locator('.ui-badge', { hasText: 'No' }).first()).toBeVisible()
    })

    test('every admin table has the same density', async ({ page, api }) => {
        await serve(api)
        const seen: string[] = []
        for (const path of [
            '/admin/users',
            '/admin/history-online',
            ...(KB ? ['/admin/knowledge-base'] : []),
            '/admin/audit-log',
        ]) {
            await page.goto(path)
            await expect(page.locator('main table td').first()).toBeVisible()
            seen.push(await density(page))
        }
        expect(new Set(seen).size).toBe(1)
    })

    test('each admin page has one page header', async ({ page, api }) => {
        await serve(api)
        for (const [path, title] of [
            ['/admin/users', 'Users'],
            ['/admin/history-online', 'History Online'],
            ['/admin/user-online', 'User Online'],
            ...(KB ? [['/admin/knowledge-base', 'Knowledge Base'] as const] : []),
            ['/admin/audit-log', 'Audit log'],
        ] as const) {
            await page.goto(path)
            await expect(page.getByRole('heading', { level: 1 })).toHaveText(title)
            await expect(page.locator('.ui-page-header')).toHaveCount(1)
        }
    })
})
