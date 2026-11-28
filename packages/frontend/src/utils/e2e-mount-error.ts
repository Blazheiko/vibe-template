import type { App, ComponentPublicInstance } from 'vue'

/**
 * feat-280 (T16): for the e2e Sentry build only (VITE_E2E_SENTRY_MOUNT_ERROR, see main.ts),
 * a page opened with `?e2e-mount-error` throws once, in the root component, during the first
 * mount. e2e/sentry/early-errors.spec.ts checks that the error reaches the SDK, which the
 * app awaits before mounting.
 */
export const E2E_MOUNT_ERROR_MESSAGE = 'feat-280 e2e: an error during the first mount'

export function installE2eMountError(app: App): void {
    if (!new URLSearchParams(window.location.search).has('e2e-mount-error')) return
    let thrown = false
    app.mixin({
        beforeMount(this: ComponentPublicInstance) {
            if (thrown || this.$parent !== null) return
            thrown = true
            throw new Error(E2E_MOUNT_ERROR_MESSAGE)
        },
    })
}
