import { computed, h, ref } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import AppleInstallDialog from '@/components/AppleInstallDialog.vue'
import PwaInstallButton from '@/components/PwaInstallButton.vue'
import type { MenuAction, MenuActionHost } from '@/components/menu/menu-items'
import { useStateStore } from '@/stores/state'
import { promptPwaInstall, usePwaInstallState } from '@/utils/pwa-install'
import type { AppleInstallPlatform } from '@/utils/apple-install'
import { currentAppleInstallPlatform } from '@/utils/apple-install'

export interface InstallAvailabilityInput {
    isAppInstalled: boolean
    /** The browser handed us a `beforeinstallprompt` we can still use. */
    browserInstallAvailable: boolean
    /** This browser has `BeforeInstallPromptEvent` at all (Chromium). */
    supportsNativeInstallPrompt: boolean
    /** Safari on iOS / iPadOS / macOS 17+, where our own dialog tells how to install. */
    applePlatform: AppleInstallPlatform | null
}

/**
 * Whether to offer "Install App". Where the browser has its own prompt, only its event counts;
 * the Apple instructions are offered only where there is no such event (Safari).
 */
export function resolveInstallAvailable(input: InstallAvailabilityInput): boolean {
    if (input.isAppInstalled) return false
    if (input.browserInstallAvailable) return true
    if (input.supportsNativeInstallPrompt) return false
    return input.applePlatform !== null
}

export interface PwaInstallButton {
    isInstallAvailable: ComputedRef<boolean>
    /** The Apple platform the dialog explains, `null` where there is none. */
    applePlatform: AppleInstallPlatform | null
    /** The Apple install dialog is open. */
    appleDialogOpen: Ref<boolean>
    installApp: () => Promise<void>
}

/**
 * The state behind the "Install App" item of the menu: the browser's own prompt where there is one,
 * our Apple install dialog where there is not. The dialog opens only from the item, never by
 * itself.
 *
 * @param beforeInstall runs first, e.g. to close the menu the click came from
 * @param beforeDialog runs just before the dialog opens, e.g. to put the focus where the dialog
 *   should return it
 */
export function usePwaInstallButton(
    beforeInstall: () => void,
    beforeDialog: () => void = () => undefined,
): PwaInstallButton {
    const stateStore = useStateStore()
    const { isInstallAvailable: browserInstallAvailable, hasInstalledRelatedApp } =
        usePwaInstallState()
    // Known at once: the item is there from the first opening of the menu, nothing shifts later.
    const applePlatform = currentAppleInstallPlatform()
    const appleDialogOpen = ref(false)

    const supportsNativeInstallPrompt =
        typeof window !== 'undefined' && 'BeforeInstallPromptEvent' in window
    const isInstallAvailable = computed(() =>
        resolveInstallAvailable({
            isAppInstalled: stateStore.isPWAMode || hasInstalledRelatedApp.value,
            browserInstallAvailable: browserInstallAvailable.value,
            supportsNativeInstallPrompt,
            applePlatform,
        }),
    )

    async function installApp(): Promise<void> {
        beforeInstall()

        const nativeInstallOutcome = await promptPwaInstall()
        // As in resolveInstallAvailable: a browser with its own prompt never gets the Apple dialog.
        if (
            nativeInstallOutcome !== null ||
            supportsNativeInstallPrompt ||
            applePlatform === null
        ) {
            return
        }

        beforeDialog()
        appleDialogOpen.value = true
    }

    return { isInstallAvailable, applePlatform, appleDialogOpen, installApp }
}

/**
 * The install item of the menu (the `menu-actions` slot of components/menu/menu-items.ts): the
 * menu closes before the prompt, and the Apple dialog gives the focus back to the menu button.
 */
export function usePwaMenuAction(host: MenuActionHost): MenuAction {
    const { isInstallAvailable, applePlatform, appleDialogOpen, installApp } = usePwaInstallButton(
        host.close,
        host.focusMenuButton,
    )
    return {
        id: 'install-app',
        available: isInstallAvailable,
        item: PwaInstallButton,
        run: () => {
            void installApp()
        },
        overlay: computed(() =>
            appleDialogOpen.value && applePlatform !== null
                ? h(AppleInstallDialog, {
                      platform: applePlatform,
                      onClose: () => {
                          appleDialogOpen.value = false
                      },
                  })
                : null,
        ),
    }
}
