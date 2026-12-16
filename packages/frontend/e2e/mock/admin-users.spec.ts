import { adminContracts } from 'shared/contracts'
import { mockContract } from './mock-contract.js'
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
