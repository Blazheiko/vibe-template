// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { moduleInstalled } from '@/__tests__/modules'

import en from '@/locales/en'
import pl from '@/locales/pl'
import uk from '@/locales/uk'
import router from '@/router'
import { ADMIN_PAGES, ADMIN_ROUTES, adminPagesFor, adminRedirect } from '../admin-pages'

/** The knowledge-base page of the support module, while it is installed. */
const KB = moduleInstalled('support') ? ['/admin/knowledge-base'] : []

// The menu and the router read one list of admin pages.
describe('admin pages by role', () => {
    it.each([
        ['user', []],
        ['support_operator', [...KB, '/admin/users', '/admin/user-online', '/admin/audit-log']],
        ['kb_editor', KB],
        ['user_admin', ['/admin/users', '/admin/user-online', '/admin/audit-log']],
        [
            'admin',
            [
                ...KB,
                '/admin/users',
                '/admin/user-online',
                '/admin/history-online',
                '/admin/audit-log',
            ],
        ],
    ] as const)('%s sees its pages', (role, paths) => {
        expect(adminPagesFor(role).map((page) => page.path)).toEqual(paths)
    })

    it('sends a role without admin permissions to the dashboard (feat-296, Р13)', () => {
        expect(adminRedirect('/admin/users', 'users.read', 'user')).toBe('/dashboard')
        expect(adminRedirect('/admin', undefined, undefined)).toBe('/dashboard')
    })

    it('sends /admin to the first page the role may see', () => {
        expect(adminRedirect('/admin', undefined, 'kb_editor')).toBe(KB[0] ?? '/dashboard')
        expect(adminRedirect('/admin/', undefined, 'user_admin')).toBe('/admin/users')
    })

    it('sends a page the role may not see to its first page, and lets the others stay', () => {
        expect(
            adminRedirect('/admin/history-online', 'users.sensitive.read', 'support_operator'),
        ).toBe(KB[0] ?? '/admin/users')
        expect(adminRedirect('/admin/users', 'users.read', 'kb_editor')).toBe(KB[0] ?? '/dashboard')
        expect(adminRedirect('/admin/history-online', 'users.sensitive.read', 'admin')).toBeNull()
    })

    it.runIf(KB.length > 0)('lets kb_editor stay on the knowledge base', () => {
        expect(adminRedirect('/admin/knowledge-base', 'kb.read', 'kb_editor')).toBeNull()
    })

    // A session the admin area refused for the staff MFA rule.
    it('sends a staff session refused for the MFA rule to the security section', () => {
        expect(adminRedirect('/admin/users', 'users.read', 'admin', 'mfa_required')).toBe(
            '/account?reason=mfa_required#security',
        )
        expect(adminRedirect('/admin', undefined, 'kb_editor', 'mfa_session_required')).toBe(
            '/account?reason=mfa_session_required#security',
        )
        // A role without admin permissions still goes to the dashboard.
        expect(adminRedirect('/admin/users', 'users.read', 'user', 'mfa_required')).toBe(
            '/dashboard',
        )
        expect(adminRedirect('/admin/users', 'users.read', 'admin', null)).toBeNull()
    })
})

// feat-468: the routes under /admin are built from the one list of pages.
describe('admin routes from ADMIN_PAGES', () => {
    it('has one child route per page, with the name, the path and the permission of the page', () => {
        expect(ADMIN_ROUTES.map((route) => route.name)).toEqual(
            ADMIN_PAGES.map((page) => page.name),
        )
        for (const page of ADMIN_PAGES) {
            const route = ADMIN_ROUTES.find((candidate) => candidate.name === page.name)
            expect(`/admin/${route?.path ?? ''}`).toBe(page.path)
            expect(route?.meta).toEqual({ permission: page.permission })
            expect(route?.component).toBe(page.component)
        }
    })

    it('has no two pages with the same name or path', () => {
        expect(new Set(ADMIN_PAGES.map((page) => page.name)).size).toBe(ADMIN_PAGES.length)
        expect(new Set(ADMIN_PAGES.map((page) => page.path)).size).toBe(ADMIN_PAGES.length)
    })

    it('keeps the route names the links and the tests use', () => {
        const names = ADMIN_PAGES.map((page) => page.name)
        expect(names).toEqual(
            expect.arrayContaining([
                'AdminUsers',
                'AdminUserOnline',
                'AdminHistoryOnline',
                'AdminAuditLog',
            ]),
        )
        if (moduleInstalled('support')) expect(names).toContain('AdminKnowledgeBase')
        else expect(names).not.toContain('AdminKnowledgeBase')
    })

    it('registers every page in the router under /admin, and the knowledge base only with its module', () => {
        const admin = router.getRoutes().filter((route) => route.path.startsWith('/admin/'))
        expect(admin.map((route) => route.path).sort()).toEqual(
            ADMIN_PAGES.map((page) => page.path).sort(),
        )
        expect(admin.some((route) => route.name === 'AdminKnowledgeBase')).toBe(
            moduleInstalled('support'),
        )
    })

    it('names every page in every language', () => {
        for (const page of ADMIN_PAGES) {
            const [, group, name] = page.labelKey.split('.')
            for (const locale of [en, uk, pl]) {
                const pages = locale.admin[group as 'pages'] as Record<string, string>
                expect(pages[name ?? ''], `${page.labelKey}`).toBeTruthy()
            }
        }
    })
})
