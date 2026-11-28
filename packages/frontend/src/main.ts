// First, before the router and Sentry are loaded: takes ?token= of a mailed link out of
// the address (feat-205).
import '@/utils/strip-url-token'
import './assets/main.css'
import './styles.css'
import './shared-components.css'

import { createApp } from 'vue'
import { createPinia } from 'pinia'

import App from './App.vue'
import router from './router'
import { useEventBus } from '@/utils/event-bus'
import { startServiceWorker } from '@/utils/sw-manager'
import { i18n } from '@/plugins/i18n'
import { sentryService as sentry } from '@/utils/sentry-service'
import { initializePwaInstallTracking } from '@/utils/pwa-install'
import { initLocaleStandalone } from '@/composables/useLocale'
import { installE2eMountError } from '@/utils/e2e-mount-error'
import { isNavigationFailure } from 'vue-router'
import {
    browserRecoveryDeps,
    installPreloadRecovery,
    isChunkLoadError,
} from '@/utils/preload-recovery'

initializePwaInstallTracking()

void bootstrap()

async function bootstrap() {
    await initLocaleStandalone()

    const app = createApp(App)

    // feat-280: before `app.use(router)`, which starts the first navigation. With Sentry on, the
    // SDK (a dynamic import) is up and its router instrumentation hooked in before that
    // navigation, so the pageload is named by its route; and the app mounts only after it, so an
    // error of the first mount reaches it. With Sentry off this returns at once and loads
    // nothing. A failed load turns Sentry off and never blocks the app.
    await sentry.init(app, router)

    // feat-278: a page chunk that fails to load is recovered (one reload to the target) and
    // reported by preload-recovery itself only when the recovery gives up. Registered before
    // the first navigation too, so it is covered.
    installPreloadRecovery(
        router,
        browserRecoveryDeps(BUILD_TIMESTAMP, (error, path) => {
            sentry.captureException(error, { extra: { targetRoute: path } })
        }),
    )
    router.onError((error, to) => {
        if (isNavigationFailure(error) || isChunkLoadError(error)) {
            return
        }

        // `to.path` and the route name only: `fullPath` carries the query (`?token=…`).
        sentry.captureException(error, {
            extra: {
                targetRoute: to.path || '',
                targetRouteName: to.name === undefined ? '' : String(to.name),
            },
        })
    })

    app.use(createPinia())
    app.use(router)
    app.use(i18n)

    // Compiled out of every build but the e2e Sentry one (a static env check).
    if (import.meta.env.VITE_E2E_SENTRY_MOUNT_ERROR === 'true') installE2eMountError(app)

    app.mount('#app')
}

startServiceWorker({
    appBuildTimestamp: BUILD_TIMESTAMP,
    reportError: (error, extra) => {
        sentry.captureException(error, { tags: { source: 'service-worker' }, extra })
    },
    announceUpdate: () => {
        useEventBus().emit('update_available')
    },
})
