import { errorReporter } from '@/utils/error-reporter'
import { useEventBus } from '@/utils/event-bus'
import { initializePwaInstallTracking } from '@/utils/pwa-install'
import { startServiceWorker } from '@/utils/sw-manager'

/**
 * The PWA's start with the page (the `app-start` slot of main.ts): the install prompt is tracked
 * from the first moment, the service worker registers after `load`, its own errors go to the error
 * reporter, and a newer build waiting is announced on the event bus (App.vue shows the banner).
 */
export function startPwa(): void {
    initializePwaInstallTracking()
    startServiceWorker({
        appBuildTimestamp: BUILD_TIMESTAMP,
        reportError: (error, extra) => {
            errorReporter.captureException(error, { tags: { source: 'service-worker' }, extra })
        },
        announceUpdate: () => {
            useEventBus().emit('update_available')
        },
    })
}
