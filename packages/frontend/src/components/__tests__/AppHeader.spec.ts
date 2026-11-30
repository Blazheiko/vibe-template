import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { reactive, ref } from 'vue'
import en from '@/locales/en'
import { headerModel, type HeaderModel } from '@/utils/header-model'
import AppHeader from '../AppHeader.vue'

// feat-295: the header's Back button, the way out of the admin area and the connection status.

const router = { push: vi.fn(), back: vi.fn(), replace: vi.fn() }
const route = reactive({ fullPath: '/support', path: '/support' })
const socket = {
    statusWebSocket: ref('OPEN'),
    socketGeneration: ref(0),
    hasOpenedInSession: ref(false),
}

vi.mock('vue-router', () => ({
    useRouter: () => router,
    useRoute: () => route,
    RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
}))
vi.mock('@/composables/useWebSocketConnection', () => ({
    useWebSocketConnection: () => socket,
}))

const page = { hideHeader: false, admin: false, dashboard: false, signedIn: true, recovery: false }
const model = (over: Partial<typeof page> = {}): HeaderModel => headerModel({ ...page, ...over })!

const mountHeader = (props: HeaderModel) =>
    mount(AppHeader, {
        props: { model: props },
        global: {
            plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })],
            stubs: { MenuButton: true, NotificationBell: true },
        },
    })

const previousEntry = (back: string | null) => {
    window.history.replaceState({ back }, '')
}

beforeEach(() => {
    vi.clearAllMocks()
    socket.statusWebSocket.value = 'OPEN'
    socket.socketGeneration.value = 0
    socket.hasOpenedInSession.value = false
})
afterEach(() => {
    window.history.replaceState(null, '')
})

describe('AppHeader Back (Р6)', () => {
    it('goes back to the previous page of the application', async () => {
        previousEntry('/notifications')
        const wrapper = mountHeader(model())
        await wrapper.get('[data-testid="header-back"]').trigger('click')
        expect(router.back).toHaveBeenCalledOnce()
        expect(router.replace).not.toHaveBeenCalled()
    })

    it('opened from outside: replaces the page with the signed-in home', async () => {
        previousEntry(null)
        const wrapper = mountHeader(model())
        const back = wrapper.get('[data-testid="header-back"]')
        expect(back.attributes('aria-label')).toBe('Back')
        await back.trigger('click')
        expect(router.replace).toHaveBeenCalledWith('/dashboard')
        expect(router.back).not.toHaveBeenCalled()
    })

    it('an anonymous visitor with nowhere to go back to gets Home, to /', async () => {
        previousEntry(null)
        const wrapper = mountHeader(model({ signedIn: false }))
        const back = wrapper.get('[data-testid="header-back"]')
        expect(back.attributes('aria-label')).toBe('Home')
        await back.trigger('click')
        expect(router.replace).toHaveBeenCalledWith('/')
        expect(wrapper.find('menu-button-stub').exists()).toBe(false)
        expect(wrapper.find('notification-bell-stub').exists()).toBe(false)
    })
})

describe('AppHeader admin variant (Р4)', () => {
    it('has the title and leaves the admin area for the signed-in home, without Back', async () => {
        const wrapper = mountHeader(model({ admin: true }))
        expect(wrapper.text()).toContain('Admin Panel')
        expect(wrapper.find('[data-testid="header-back"]').exists()).toBe(false)
        await wrapper.get('[data-testid="admin-exit"]').trigger('click')
        expect(router.push).toHaveBeenCalledWith('/dashboard')
    })
})

// feat-296 (Р6, Р13): the dashboard is the signed-in home.
describe('AppHeader and the dashboard', () => {
    it('the logo leads to the dashboard for whoever is signed in, home for an anonymous visitor', () => {
        expect(mountHeader(model()).get('.brand').attributes('href')).toBe('/dashboard')
        expect(
            mountHeader(model({ signedIn: false }))
                .get('.brand')
                .attributes('href'),
        ).toBe('/')
    })

    it('no Back on the dashboard', () => {
        expect(
            mountHeader(model({ dashboard: true }))
                .find('[data-testid="header-back"]')
                .exists(),
        ).toBe(false)
    })

    it('the menu gets its Dashboard item outside a recovery session only', () => {
        const menu = (over: Partial<typeof page>) =>
            mountHeader(model(over)).get('menu-button-stub').attributes('dashboard')
        expect(menu({})).toBe('true')
        expect(menu({ recovery: true })).toBe('false')
    })
})

// feat-306 (US 25): a recovery session can open only the account page.
describe('AppHeader in a recovery session', () => {
    it('the logo leads to the account page and there is no Back', () => {
        const wrapper = mountHeader(model({ recovery: true }))
        expect(wrapper.find('.brand').attributes('href')).toBe('/account')
        expect(wrapper.find('[data-testid="header-back"]').exists()).toBe(false)
    })

    it('outside it the logo leads to the dashboard', () => {
        expect(mountHeader(model()).find('.brand').attributes('href')).toBe('/dashboard')
    })
})

describe('AppHeader connection status (Р10)', () => {
    const pill = (wrapper: ReturnType<typeof mountHeader>) =>
        wrapper.find('[data-testid="connection-status"]')

    it('nothing before the first open and nothing while open', async () => {
        socket.statusWebSocket.value = 'CLOSED'
        const wrapper = mountHeader(model())
        expect(pill(wrapper).exists()).toBe(false)
        socket.hasOpenedInSession.value = true
        socket.statusWebSocket.value = 'OPEN'
        await wrapper.vm.$nextTick()
        expect(pill(wrapper).exists()).toBe(false)
    })

    it('after the first open: Offline, then Reconnecting…', async () => {
        socket.hasOpenedInSession.value = true
        socket.statusWebSocket.value = 'CLOSED'
        const wrapper = mountHeader(model())
        expect(pill(wrapper).text()).toBe('Offline')
        socket.statusWebSocket.value = 'CONNECTING'
        await wrapper.vm.$nextTick()
        expect(pill(wrapper).text()).toBe('Reconnecting…')
    })

    it('never in a recovery session', () => {
        socket.hasOpenedInSession.value = true
        socket.statusWebSocket.value = 'CLOSED'
        expect(pill(mountHeader(model({ recovery: true }))).exists()).toBe(false)
    })
    // feat-306: socketGeneration counts sockets since the page loaded; after a sign-out and a
    // sign-in the first connect of the new session is not a reconnect.
    it('nothing while the first socket of a new session connects', () => {
        socket.socketGeneration.value = 3
        socket.hasOpenedInSession.value = false
        socket.statusWebSocket.value = 'CONNECTING'
        expect(pill(mountHeader(model())).exists()).toBe(false)
    })
})
