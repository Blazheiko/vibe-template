import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createI18n } from 'vue-i18n'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Role } from 'shared/access'

import { asEntityId, asIsoDateTime, testUser } from '@/__tests__/brands'
import { moduleInstalled } from '@/__tests__/modules'
import en from '@/locales/en'
import pl from '@/locales/pl'
import uk from '@/locales/uk'
import { useNotificationsStore } from '@/stores/notifications'
import type * as Api from '@/utils/api'
import { useUserStore, type User } from '@/stores/user'
import { adminPagesFor } from '@/views/admin/admin-pages'
import DashboardView from '../DashboardView.vue'

// The first version of the dashboard — only what the client already knows.

// With a signed-in user the notifications store reads the count 300 ms later
// (refreshSoon). Through the real API that fetch fails in jsdom ("Network error" on
// console.error), and a slow run caught it in a later test; the count here is set by hand, so the
// read never answers.
vi.mock('@/utils/api', async (importOriginal) => ({
    ...(await importOriginal<typeof Api>()),
    notificationsApi: { unreadCount: () => new Promise(() => {}) },
}))

const RouterLink = { props: ['to'], template: '<a :href="to"><slot /></a>' }

const mountDashboard = (
    fields: Partial<User> = {},
    { unread = 0, locale = 'en' }: { unread?: number; locale?: 'en' | 'uk' | 'pl' } = {},
) => {
    useUserStore().setUser(
        testUser({ id: asEntityId(7), name: 'Jane Doe', email: 'jane@example.com', ...fields }),
    )
    useNotificationsStore().unreadCount = unread
    return mount(DashboardView, {
        global: {
            plugins: [createI18n({ legacy: false, locale, messages: { en, uk, pl } })],
            // The security card reads the API; DashboardSecurityCard.spec.ts tests it.
            stubs: { RouterLink, DashboardSecurityCard: SecurityCard },
        },
    })
}

const SecurityCard = { template: '<section data-testid="dashboard-card-security" />' }

const card = (wrapper: ReturnType<typeof mountDashboard>, id: string) =>
    wrapper.find(`[data-testid="dashboard-card-${id}"]`)

beforeEach(() => {
    setActivePinia(createPinia())
})

describe('DashboardView', () => {
    it('greets the user by name, with the avatar (initial without a picture)', () => {
        const wrapper = mountDashboard()
        expect(wrapper.get('h1').text()).toBe('Dashboard')
        expect(wrapper.text()).toContain('Hello, Jane Doe')
        expect(wrapper.get('[data-testid="dashboard-avatar"]').text()).toBe('J')
    })

    it.each([
        ['uk', 'Огляд'],
        ['pl', 'Przegląd'],
    ] as const)('is titled in %s as "%s"', (locale, title) => {
        expect(mountDashboard({}, { locale }).get('h1').text()).toBe(title)
    })

    it('leads to the account, the notifications and, with the support module, support', () => {
        const wrapper = mountDashboard()
        expect(card(wrapper, 'account').get('a').attributes('href')).toBe('/account')
        expect(card(wrapper, 'notifications').get('a').attributes('href')).toBe('/notifications')
        // The card of the support module, while it is installed.
        const support = card(wrapper, 'support')
        const supportHref = support.exists() ? support.get('a').attributes('href') : null
        expect(supportHref).toBe(moduleInstalled('support') ? '/support' : null)
    })

    it('shows the unread count on the notifications card, and none without unread', () => {
        expect(card(mountDashboard({}, { unread: 3 }), 'notifications').text()).toContain(
            '3 unread',
        )
        setActivePinia(createPinia())
        expect(
            card(mountDashboard({}, { unread: 0 }), 'notifications')
                .find('[data-testid="dashboard-unread"]')
                .exists(),
        ).toBe(false)
    })

    it('a regular user has no admin card', () => {
        expect(card(mountDashboard({ role: 'user' }), 'admin').exists()).toBe(false)
    })

    // kb_editor has pages only with the support module (its knowledge base).
    it.each(
        (['kb_editor', 'support_operator', 'admin'] as const).filter(
            (role) => adminPagesFor(role).length > 0,
        ),
    )('staff (%s) gets an admin card with exactly the pages of the role', (role: Role) => {
        const links = card(mountDashboard({ role }), 'admin')
            .findAll('a')
            .map((link) => link.attributes('href'))
        expect(links).toEqual(adminPagesFor(role).map((page) => page.path))
        expect(links.length).toBeGreaterThan(0)
    })

    it('reminds to verify an unverified email, and leads to the account for it', () => {
        const reminder = mountDashboard({ emailVerified: false }).get(
            '[data-testid="dashboard-email-reminder"]',
        )
        expect(reminder.text()).toContain('jane@example.com')
        expect(reminder.get('a').attributes('href')).toBe('/account')
    })

    it('has the security card (feat-303), but not in a recovery session', () => {
        expect(card(mountDashboard(), 'security').exists()).toBe(true)
        setActivePinia(createPinia())
        useUserStore().setRecovery({
            expiresAt: asIsoDateTime('2026-11-22T12:15:00.000Z'),
            replaced: false,
        })
        expect(card(mountDashboard(), 'security').exists()).toBe(false)
    })

    it('no reminder for a verified email or an account without one', () => {
        const reminder = '[data-testid="dashboard-email-reminder"]'
        expect(mountDashboard({ emailVerified: true }).find(reminder).exists()).toBe(false)
        setActivePinia(createPinia())
        expect(
            mountDashboard({ email: undefined, phone: '+15551234567', emailVerified: false })
                .find(reminder)
                .exists(),
        ).toBe(false)
    })
})
