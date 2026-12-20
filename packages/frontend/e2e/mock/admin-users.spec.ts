import type { Locator, Page } from '@playwright/test'
import { adminContracts } from 'shared/contracts'
import { mockContract, mockContractError } from './mock-contract.js'
import { expectRequests, requestOf } from './network.js'
import { expect, sessionUser, test } from './support.js'

// feat-155 (review 2026-11-10, M4): the admin user list is paged. The first page says there is
// more and hands out a cursor; "Load more" asks for the page after it and adds it to the list.

const ADMIN = sessionUser({ id: '1', name: 'Admin', email: 'admin@example.test', role: 'admin' })

const user = (id: number) => ({
    id: String(id),
    name: `User ${String(id)}`,
    email: `user-${String(id)}@example.test`,
    registeredAt: '2026-11-10T10:00:00.000Z',
    role: 'user' as const,
    emailVerified: true,
})

// Newest first: ids 101 … 2 on the first page, id 1 on the second.
const FIRST_PAGE = Array.from({ length: 100 }, (_, index) => user(101 - index))

test('the admin user list loads the next page through the cursor of the first', async ({
    page,
    api,
}) => {
    api.setSession(ADMIN)
    api.ignoreOtherRequests()
    const listRequests: URL[] = []
    page.on('request', (request) => {
        const url = new URL(request.url())
        if (url.pathname === '/api/admin/users') listRequests.push(url)
    })
    await mockContract(
        api,
        adminContracts.users,
        { status: 'success', items: FIRST_PAGE, total: 101, nextCursor: '2' },
        { query: true },
    )

    await page.goto('/admin/users')

    await expect(page.getByText('Loaded: 100 / 101')).toBeVisible()
    const loadMore = page.getByRole('button', { name: 'Load more' })
    await expect(loadMore).toBeVisible()
    await expect(page.getByRole('cell', { name: 'user-1@example.test', exact: true })).toHaveCount(
        0,
    )

    await mockContract(
        api,
        adminContracts.users,
        { status: 'success', items: [user(1)], total: 101, nextCursor: null },
        { query: true },
    )
    await loadMore.click()

    await expect(page.getByText('Loaded: 101 / 101')).toBeVisible()
    await expect(page.getByRole('cell', { name: 'user-1@example.test', exact: true })).toBeVisible()
    // The page that was shown is still there, and there is nothing more to load.
    await expect(
        page.getByRole('cell', { name: 'user-101@example.test', exact: true }),
    ).toBeVisible()
    await expect(loadMore).toHaveCount(0)

    expect(listRequests).toHaveLength(2)
    expect(listRequests[0]?.searchParams.get('cursor')).toBeNull()
    expect(listRequests[0]?.searchParams.get('limit')).toBe('100')
    expect(listRequests[1]?.searchParams.get('cursor')).toBe('2')
})

// A user_admin changes a role from the list; the dialog offers only the roles it
// manages, and a refusal shows the server's reason.
test('a user_admin changes the role of a user from the list', async ({ page, api }) => {
    api.setSession(
        sessionUser({ id: '1', name: 'People', email: 'people@example.test', role: 'user_admin' }),
    )
    api.ignoreOtherRequests()
    await mockContract(
        api,
        adminContracts.users,
        {
            status: 'success',
            items: [user(7), { ...user(8), emailVerified: false }],
            total: 2,
            nextCursor: null,
        },
        { query: true },
    )
    await mockContract(
        api,
        adminContracts.setUserRole,
        { status: 'success', user: { id: '7', role: 'kb_editor' }, changed: true },
        { params: { id: '7' } },
    )

    await page.goto('/admin/users')

    const row = page.getByRole('row', { name: /user-7@example\.test/ })
    await row.getByRole('button', { name: 'Change role' }).click()
    const dialog = page.getByRole('dialog', { name: 'Change role' })
    await expect(dialog.getByRole('radio')).toHaveCount(2)
    await dialog.getByLabel('Knowledge base editor').check()
    // After the change the list reads the selection again; the server now has the role.
    await mockContract(
        api,
        adminContracts.users,
        {
            status: 'success',
            items: [
                { ...user(7), role: 'kb_editor' },
                { ...user(8), emailVerified: false },
            ],
            total: 2,
            nextCursor: null,
        },
        { query: true },
    )
    const reread = page.waitForRequest((request) => request.url().includes('/api/admin/users?'))
    await dialog.getByRole('button', { name: 'Change role' }).click()
    await reread

    await expect(dialog).toHaveCount(0)
    await expect(row.getByRole('cell', { name: 'Knowledge base editor' })).toBeVisible()
    expect(api.callsTo('admin/users/7/role')).toEqual([
        { method: 'PATCH', path: '/api/admin/users/7/role', body: { role: 'kb_editor' } },
    ])

    // An unverified account: the staff roles are offered but cannot be chosen.
    await page
        .getByRole('row', { name: /user-8@example\.test/ })
        .getByRole('button', { name: 'Change role' })
        .click()
    await expect(
        page.getByRole('dialog', { name: 'Change role' }).getByLabel('Support operator'),
    ).toBeDisabled()
})

// The role dialog submits through useApiForm: a submit while one runs sends nothing, a refusal
// is the form's error and closes nothing. Checked by the requests of each action.
test.describe('the role dialog against the network', () => {
    const USER_ADMIN = sessionUser({
        id: '1',
        name: 'People',
        email: 'people@example.test',
        role: 'user_admin',
    })
    const LIST = { status: 'success' as const, items: [user(7)], total: 1, nextCursor: null }
    const CHANGED = {
        status: 'success' as const,
        user: { id: '7', role: 'kb_editor' as const },
        changed: true,
    }
    const users = requestOf(adminContracts.users)
    const setRole = requestOf(adminContracts.setUserRole, { id: '7' })

    test.beforeEach(async ({ api }) => {
        api.setSession(USER_ADMIN)
        api.ignoreOtherRequests()
        await mockContract(api, adminContracts.users, LIST, { query: true })
    })

    const openDialog = async (page: Page): Promise<Locator> => {
        await page.goto('/admin/users')
        await page
            .getByRole('row', { name: /user-7@example\.test/ })
            .getByRole('button', { name: 'Change role' })
            .click()
        const dialog = page.getByRole('dialog', { name: 'Change role' })
        await dialog.getByLabel('Knowledge base editor').check()
        return dialog
    }

    test('a double click changes the role once; the dialog is busy until the answer', async ({
        page,
        api,
    }) => {
        await mockContract(api, adminContracts.setUserRole, CHANGED, {
            params: { id: '7' },
            delayMs: 400,
        })
        const dialog = await openDialog(page)
        await mockContract(
            api,
            adminContracts.users,
            { ...LIST, items: [{ ...user(7), role: 'kb_editor' }] },
            { query: true },
        )

        await expectRequests(
            page,
            [
                { ...setRole, status: 200 },
                { ...users, times: 1 },
            ],
            async () => {
                await dialog.getByRole('button', { name: 'Change role' }).dblclick()
                await expect(dialog.getByRole('button', { name: 'Saving...' })).toBeDisabled()
                await expect(dialog).toHaveCount(0)
                await expect(
                    page
                        .getByRole('row', { name: /user-7@example\.test/ })
                        .getByRole('cell', { name: 'Knowledge base editor' }),
                ).toBeVisible()
            },
        )
    })

    test('a refusal is the error of the dialog: it stays open, the list is not read again', async ({
        page,
        api,
    }) => {
        await mockContract(api, adminContracts.setUserRole, CHANGED, { params: { id: '7' } })
        await mockContractError(
            api,
            adminContracts.setUserRole,
            409,
            { status: 'error', code: 'conflict', message: 'Last admin', reason: 'last_admin' },
            { params: { id: '7' }, times: 1 },
        )
        const dialog = await openDialog(page)
        const submit = dialog.getByRole('button', { name: 'Change role' })

        await expectRequests(
            page,
            [
                { ...setRole, status: 409 },
                { ...users, times: 0 },
            ],
            async () => {
                await submit.click()
                await expect(dialog.getByRole('alert')).toHaveText(
                    'The last administrator keeps the role.',
                )
            },
        )
        await expect(dialog.getByLabel('Knowledge base editor')).toBeChecked()
        await expect(submit).toBeEnabled()

        // The same choice again: the answer is a success now, and only now the list is read again.
        await expectRequests(
            page,
            [
                { ...setRole, status: 200 },
                { ...users, times: 1 },
            ],
            async () => {
                await submit.click()
                await expect(dialog).toHaveCount(0)
            },
        )
    })
})

// The request budget of the page: going to the user list from another admin page asks for its
// first page once, and for nothing else. Measured after the app has started, so the requests of
// the start (the session, the socket token) are not the page's.
test('opening the user list sends one request, for its first page', async ({ page, api }) => {
    api.setSession(ADMIN)
    api.ignoreOtherRequests()
    await mockContract(
        api,
        adminContracts.auditEvents,
        { status: 'success', items: [], nextCursor: null },
        { query: 'optional' },
    )
    await mockContract(
        api,
        adminContracts.users,
        { status: 'success', items: [user(7)], total: 1, nextCursor: null },
        { query: true },
    )
    await page.goto('/admin/audit-log')
    await expect(page.getByRole('heading', { name: 'Audit log' })).toBeVisible()

    await expectRequests(
        page,
        [{ ...requestOf(adminContracts.users), status: 200 }],
        async () => {
            await page.getByRole('link', { name: 'Users', exact: true }).click()
            await expect(
                page.getByRole('cell', { name: 'user-7@example.test', exact: true }),
            ).toBeVisible()
        },
        { exclusive: true },
    )
})
