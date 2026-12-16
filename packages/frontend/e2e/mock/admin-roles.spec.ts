import type { Role } from 'shared/access'
import { moduleInstalled } from './modules.js'
import { expect, sessionUser, test } from './support.js'

// Each role sees the admin pages it may use,
// `/admin` opens the first of them, a page it may not use goes to that first page, and a role
// without admin permissions goes to the account page. The backend checks every request anyway.

const session = (role: Role) =>
    sessionUser({ id: '1', name: 'Staff', email: 'staff@example.test', role })

// The knowledge base is a page of the `support` module: without it the menu and the first page of
// the roles that had it are the next ones, and a role with no other page goes to the dashboard.
const KB = moduleInstalled('support')
const withKb = (...pages: string[]): string[] => (KB ? ['Knowledge Base', ...pages] : pages)
const firstOf = (kb: string, other: string): string => (KB ? kb : other)

const MENU = withKb('Users', 'User Online', 'History Online', 'Audit Log')
const KNOWLEDGE_BASE = '/admin/knowledge-base'

const cases: { role: Role; first: string; menu: string[] }[] = [
    {
        role: 'support_operator',
        first: firstOf(KNOWLEDGE_BASE, '/admin/users'),
        menu: withKb('Users', 'User Online', 'Audit Log'),
    },
    {
        role: 'kb_editor',
        first: firstOf(KNOWLEDGE_BASE, '/dashboard'),
        menu: withKb(),
    },
    {
        role: 'user_admin',
        first: '/admin/users',
        menu: ['Users', 'User Online', 'Audit Log'],
    },
    { role: 'admin', first: firstOf(KNOWLEDGE_BASE, '/admin/users'), menu: MENU },
]

for (const { role, first, menu } of cases) {
    test(`${role}: the menu and /admin`, async ({ page, api }) => {
        api.setSession(session(role))
        api.ignoreOtherRequests()

        await page.goto('/admin')

        await expect(page).toHaveURL(new RegExp(`${first}$`))
        const sidebar = page.locator('.admin-sidebar')
        for (const label of MENU) {
            await expect(sidebar.getByText(label, { exact: true })).toHaveCount(
                (menu as readonly string[]).includes(label) ? 1 : 0,
            )
        }
    })
}

const REFUSED: { role: Role; first: string; refused: string }[] = [
    {
        role: 'support_operator',
        first: firstOf(KNOWLEDGE_BASE, '/admin/users'),
        refused: '/admin/history-online',
    },
    { role: 'kb_editor', first: firstOf(KNOWLEDGE_BASE, '/dashboard'), refused: '/admin/users' },
    // The audit log needs audit.read.account, which user_admin has; history-online it does not.
    { role: 'user_admin', first: '/admin/users', refused: '/admin/history-online' },
]

for (const { role, first, refused } of REFUSED) {
    test(`${role}: a page it may not use goes to its first page`, async ({ page, api }) => {
        api.setSession(session(role))
        api.ignoreOtherRequests()

        await page.goto(refused)

        await expect(page).toHaveURL(new RegExp(`${first}$`))
    })
}

test('a user without admin permissions goes to the dashboard', async ({ page, api }) => {
    api.setSession(session('user'))
    api.ignoreOtherRequests()

    await page.goto('/admin/users')

    await expect(page).toHaveURL(/\/dashboard$/)
})
