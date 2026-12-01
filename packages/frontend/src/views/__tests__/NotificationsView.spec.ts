import { flushPromises, mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { reactive } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

import en from '@/locales/en'

// feat-236 (Р11): the history page counts as an open list while mounted, has the two tabs and
// "show more", and shows the notice of an opening that failed.
const route = reactive({ query: {} })
vi.mock('vue-router', () => ({ useRoute: () => route }))
vi.mock('@/stores/state', () => ({ useStateStore: () => ({ timeZone: 'UTC' }) }))

const store = reactive({
    unreadCount: 1,
    badge: '1',
    items: [
        {
            id: '3',
            kind: 'security.new_sign_in',
            category: 'security',
            params: { device: 'Chrome on macOS' },
            link: '/account#sessions',
            createdAt: '2026-11-20T10:00:00.000Z',
            readAt: null,
        },
    ],
    next: '3',
    gap: null as { next: string; floor: string } | null,
    loadingGap: false,
    // As the store splits them: above the gap everything newer than its floor.
    get itemsAboveGap(): { id: string }[] {
        const gap = this.gap
        return gap === null
            ? this.items
            : this.items.filter((i) => Number(i.id) > Number(gap.floor))
    },
    get itemsBelowGap(): { id: string }[] {
        const gap = this.gap
        return gap === null ? [] : this.items.filter((i) => Number(i.id) <= Number(gap.floor))
    },
    loaded: true,
    loadFailed: false,
    loadingMore: false,
    unreadOnly: false,
    openList: vi.fn(),
    closeList: vi.fn(),
    setUnreadOnly: vi.fn(),
    loadMore: vi.fn(),
    fillGap: vi.fn(),
    markAllRead: vi.fn(),
    readNow: vi.fn(),
})
vi.mock('@/stores/notifications', () => ({ useNotificationsStore: () => store }))

const { default: NotificationsView } = await import('../NotificationsView.vue')
const i18n = createI18n({ legacy: false, locale: 'en', messages: { en } })
const render = () =>
    mount(NotificationsView, {
        global: { plugins: [i18n], stubs: { RouterLink: { template: '<a><slot /></a>' } } },
    })

const ITEMS = [...store.items]

afterEach(() => {
    vi.clearAllMocks()
    route.query = {}
    store.items = [...ITEMS]
    store.loaded = true
    store.loadFailed = false
    store.unreadOnly = false
    store.gap = null
})

describe('NotificationsView', () => {
    it('opens the list on mount and closes it on unmount, once each', () => {
        const wrapper = render()
        expect(store.openList).toHaveBeenCalledExactlyOnceWith('page')
        wrapper.unmount()
        expect(store.closeList).toHaveBeenCalledExactlyOnceWith('page')
    })

    it('renders the text of the kind with its params', () => {
        const wrapper = render()
        expect(wrapper.text()).toContain('Signed in from Chrome on macOS.')
    })

    it('switches tabs and loads more through the store', async () => {
        const wrapper = render()
        await wrapper.get('[data-testid="notifications-tab-unread"]').trigger('click')
        expect(store.setUnreadOnly).toHaveBeenCalledWith(true)
        await wrapper.get('[data-testid="notifications-more"]').trigger('click')
        expect(store.loadMore).toHaveBeenCalledOnce()
    })

    it.each(['gone', 'error'])('shows the %s notice of a failed opening', async (notice) => {
        route.query = { notice }
        const wrapper = render()
        await flushPromises()
        expect(wrapper.get('[data-testid="notifications-notice"]').text()).toBe(
            en.notifications.notice[notice as 'gone' | 'error'],
        )
    })

    // feat-309: the loaded tail stays below a gap the read again did not close.
    it('shows the gap between the head and the tail, and fills it through the store', async () => {
        const at = (id: string) => ({ ...ITEMS[0], id })
        store.items = [at('100'), at('99'), at('3')]
        const wrapper = render()
        expect(wrapper.find('[data-testid="notifications-gap"]').exists()).toBe(false)

        store.gap = { next: '99', floor: '3' }
        await flushPromises()
        const list = wrapper.get('[data-testid="notifications-list"]').element
        const gap = wrapper.get('[data-testid="notifications-gap"]').element
        const children = [...list.children]
        expect(children.indexOf(gap)).toBe(2)
        expect(children).toHaveLength(4)

        await wrapper.get('[data-testid="notifications-gap-fill"]').trigger('click')
        expect(store.fillGap).toHaveBeenCalledOnce()
        expect(wrapper.text()).toContain('Show missed notifications')
    })

    it('the page header is the one h1, with "mark all as read" as its action', () => {
        const wrapper = render()
        const h1 = wrapper.findAll('h1')
        expect(h1).toHaveLength(1)
        expect(h1[0].text()).toBe('Notifications')
        expect(
            wrapper.get('.ui-page-header [data-testid="notifications-page-mark-all"]').text(),
        ).toBe('Mark all as read')
    })

    // feat-300 (story 61): skeletons while loading, an empty state, never a blank page.
    it('shows a skeleton list while the first page loads, and no empty state', () => {
        store.loaded = false
        store.items = []
        const wrapper = render()
        const loading = wrapper.get('[data-testid="notifications-loading"]')
        expect(loading.attributes('role')).toBe('status')
        expect(loading.attributes('aria-busy')).toBe('true')
        expect(loading.text()).toBe('Loading notifications…')
        expect(loading.findAll('.ui-skeleton').length).toBeGreaterThan(0)
        expect(wrapper.find('[data-testid="notifications-empty"]').exists()).toBe(false)
        expect(wrapper.find('[data-testid="notifications-list"]').exists()).toBe(false)
    })

    it('a load that failed before anything came says so, with no skeleton', () => {
        store.loaded = false
        store.loadFailed = true
        store.items = []
        const wrapper = render()
        expect(wrapper.get('[data-testid="notifications-error"]').text()).toContain(
            'Could not load notifications',
        )
        expect(wrapper.find('[data-testid="notifications-loading"]').exists()).toBe(false)
    })

    it.each([
        [false, 'No notifications yet', 'Security alerts and support replies will appear here.'],
        [true, 'No unread notifications', 'You have read them all.'],
    ])('an empty list (unread only: %s) shows an empty state', (unreadOnly, title, hint) => {
        store.unreadOnly = unreadOnly
        store.items = []
        const wrapper = render()
        const empty = wrapper.get('[data-testid="notifications-empty"]')
        expect(empty.get('h2').text()).toBe(title)
        expect(empty.text()).toContain(hint)
        expect(wrapper.find('[data-testid="notifications-list"]').exists()).toBe(false)
    })
})
