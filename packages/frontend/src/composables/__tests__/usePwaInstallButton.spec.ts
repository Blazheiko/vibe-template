import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, reactive, ref } from 'vue'
import { mount } from '@vue/test-utils'
import type { AppleInstallPlatform } from '@/utils/apple-install'

// feat-076 (J), feat-292: the "Install App" item of the menu: when it is offered, and what a click
// does — the native prompt where the browser has one, our Apple dialog where it has not.

const state = reactive({ isPWAMode: false })
vi.mock('@/stores/state', () => ({ useStateStore: () => state }))

const isInstallAvailable = ref(false)
const hasInstalledRelatedApp = ref(false)
const promptPwaInstall = vi.hoisted(() => vi.fn())
vi.mock('@/utils/pwa-install', () => ({
    usePwaInstallState: () => ({ isInstallAvailable, hasInstalledRelatedApp }),
    promptPwaInstall,
}))

const platform = vi.hoisted(() => ({ current: null as AppleInstallPlatform | null }))
vi.mock('@/utils/apple-install', () => ({
    currentAppleInstallPlatform: () => platform.current,
}))

const { resolveInstallAvailable, usePwaInstallButton, usePwaMenuAction } =
    await import('../usePwaInstallButton')

afterEach(() => {
    state.isPWAMode = false
    isInstallAvailable.value = false
    hasInstalledRelatedApp.value = false
    platform.current = null
    promptPwaInstall.mockReset()
})

describe('resolveInstallAvailable', () => {
    const base = {
        isAppInstalled: false,
        browserInstallAvailable: false,
        supportsNativeInstallPrompt: false,
        applePlatform: null,
    }

    it.each([
        [
            'installed beats everything',
            { ...base, isAppInstalled: true, browserInstallAvailable: true },
            false,
        ],
        [
            'installed: no Apple dialog either',
            { ...base, isAppInstalled: true, applePlatform: 'ios-safari' as const },
            false,
        ],
        ['the browser has a prompt ready', { ...base, browserInstallAvailable: true }, true],
        [
            'a Chromium browser without a prompt (yet)',
            { ...base, supportsNativeInstallPrompt: true },
            false,
        ],
        ['Safari on a Mac', { ...base, applePlatform: 'macos-safari' as const }, true],
        ['another browser on iOS', { ...base, applePlatform: 'ios-other' as const }, true],
        ['no native prompt and no Apple platform (Firefox)', base, false],
    ])('%s', (_name, input, expected) => {
        expect(resolveInstallAvailable(input)).toBe(expected)
    })
})

function host(beforeInstall: () => void = () => undefined, beforeDialog?: () => void) {
    let api!: ReturnType<typeof usePwaInstallButton>
    const wrapper = mount(
        defineComponent({
            setup() {
                api = usePwaInstallButton(beforeInstall, beforeDialog)
                return () => h('div')
            },
        }),
    )
    return { api, wrapper }
}

describe('usePwaInstallButton', () => {
    it('offers the install while the browser has a prompt, and stops once the app is installed', () => {
        const { api, wrapper } = host()
        expect(api.isInstallAvailable.value).toBe(false)
        isInstallAvailable.value = true
        expect(api.isInstallAvailable.value).toBe(true)
        hasInstalledRelatedApp.value = true
        expect(api.isInstallAvailable.value).toBe(false)
        wrapper.unmount()
    })

    it('offers it in Safari from the start, and not when the page runs as the installed app', () => {
        platform.current = 'ios-safari'
        const first = host()
        expect(first.api.isInstallAvailable.value).toBe(true)
        expect(first.api.appleDialogOpen.value).toBe(false)
        first.wrapper.unmount()

        state.isPWAMode = true
        const second = host()
        expect(second.api.isInstallAvailable.value).toBe(false)
        second.wrapper.unmount()
    })

    it('a click closes the menu first, then uses the native prompt and never opens the dialog', async () => {
        const order: string[] = []
        promptPwaInstall.mockImplementation(() => {
            order.push('prompt')
            return Promise.resolve('accepted')
        })
        platform.current = 'macos-safari'
        const { api, wrapper } = host(
            () => order.push('close'),
            () => order.push('focus'),
        )
        await api.installApp()
        expect(order).toEqual(['close', 'prompt'])
        expect(api.appleDialogOpen.value).toBe(false)
        wrapper.unmount()
    })

    it('opens the Apple dialog when the browser had no prompt, after moving the focus', async () => {
        const order: string[] = []
        promptPwaInstall.mockResolvedValue(null)
        platform.current = 'macos-safari'
        const { api, wrapper } = host(
            () => order.push('close'),
            () => order.push(`focus, open=${String(api.appleDialogOpen.value)}`),
        )
        await api.installApp()
        expect(order).toEqual(['close', 'focus, open=false'])
        expect(api.appleDialogOpen.value).toBe(true)
        wrapper.unmount()
    })

    it('never opens the Apple dialog in a browser with its own prompt', async () => {
        vi.stubGlobal('BeforeInstallPromptEvent', function BeforeInstallPromptEvent() {})
        promptPwaInstall.mockResolvedValue(null)
        platform.current = 'macos-safari'
        const { api, wrapper } = host()
        expect(api.isInstallAvailable.value).toBe(false)
        await api.installApp()
        expect(api.appleDialogOpen.value).toBe(false)
        wrapper.unmount()
        vi.unstubAllGlobals()
    })

    it('opens nothing without a prompt outside Apple platforms', async () => {
        promptPwaInstall.mockResolvedValue(null)
        const { api, wrapper } = host()
        await api.installApp()
        expect(api.appleDialogOpen.value).toBe(false)
        wrapper.unmount()
    })
})

// The menu action of the install item (menu-items.ts, `menu-actions`).
describe('usePwaMenuAction', () => {
    const withAction = () => {
        const host = { close: vi.fn(), focusMenuButton: vi.fn() }
        let action: ReturnType<typeof usePwaMenuAction> | undefined
        mount(
            defineComponent({
                setup() {
                    action = usePwaMenuAction(host)
                    return () => h('div')
                },
            }),
        )
        if (action === undefined) throw new Error('no action')
        return { host, action }
    }

    it('is the install item, available as the install state says', () => {
        isInstallAvailable.value = true
        const { action } = withAction()
        expect(action.id).toBe('install-app')
        expect(action.available.value).toBe(true)
        expect(action.overlay.value).toBeNull()
    })

    it('on Safari closes the menu, returns the focus to its button and shows the Apple dialog', async () => {
        platform.current = 'ios-safari'
        promptPwaInstall.mockResolvedValue(null)
        const { host, action } = withAction()
        action.run()
        await vi.waitFor(() => {
            expect(action.overlay.value).not.toBeNull()
        })
        expect(host.close).toHaveBeenCalledOnce()
        expect(host.focusMenuButton).toHaveBeenCalledOnce()
    })
})
