import type { ModuleMenuAction } from '@/components/menu/menu-items'
import { usePwaMenuAction } from '@/composables/usePwaInstallButton'
import { startPwa } from '@/utils/pwa-start'

// The public entry of the `pwa` module in the frontend (modules/pwa/module.json): what the
// assembly points take from it, each at its named slot: the start with the page (the service
// worker, the install prompt) and the install item of the menu. The service worker itself is a
// build of its own (vite.sw.config.ts, `build-sw`); its push handlers serve the `push` module,
// which requires this one.

/** The `app-start` slot of main.ts. */
export const pwaModuleStart: () => void = startPwa

/** The `menu-actions` slot of components/menu/menu-items.ts. */
export const pwaModuleMenuActions: readonly ModuleMenuAction[] = [usePwaMenuAction]
