// First, before the router and an error reporter are loaded: takes ?token= of a mailed link
// out of the address.
import '@/utils/strip-url-token'
import './styles.css'

import { createApp } from 'vue'
import { createPinia } from 'pinia'

import App from './App.vue'
import router from './router'
import { i18n } from '@/plugins/i18n'
import { errorReporter } from '@/utils/error-reporter'
import { initLocaleStandalone } from '@/composables/useLocale'
import { isNavigationFailure } from 'vue-router'
import {
    browserRecoveryDeps,
    installPreloadRecovery,
    isChunkLoadError,
} from '@/utils/preload-recovery'
// @module-imports
import { pwaModuleStart } from '@/modules/pwa'

void bootstrap()

// What a module starts with the page, once (the `pwa` module: its service worker and install
// prompt). Right after bootstrap() began: its first await is still ahead, so no early event of
// the page is missed.
const APP_START: readonly (() => void)[] = [
    // @module-slot app-start
    pwaModuleStart,
]
for (const start of APP_START) start()

async function bootstrap() {
    await initLocaleStandalone()

    const app = createApp(App)

    // Before `app.use(router)`, which starts the first navigation: a reporter (the `sentry`
    // module: its SDK, a dynamic import) is up and its router instrumentation hooked in before
    // that navigation, so the pageload is named by its route; and the app mounts only after it,
    // so an error of the first mount reaches it. Without a reporter, or with it off, this returns
    // at once and loads nothing; a reporter that fails to load never blocks the app.
    await errorReporter.init(app, router)

    // A page chunk that fails to load is recovered (one reload to the target) and
    // reported by preload-recovery itself only when the recovery gives up. Registered before
    // the first navigation too, so it is covered.
    installPreloadRecovery(
        router,
        browserRecoveryDeps(BUILD_TIMESTAMP, (error, path) => {
            errorReporter.captureException(error, { extra: { targetRoute: path } })
        }),
    )
    router.onError((error, to) => {
        if (isNavigationFailure(error) || isChunkLoadError(error)) {
            return
        }

        // `to.path` and the route name only: `fullPath` carries the query (`?token=…`).
        errorReporter.captureException(error, {
            extra: {
                targetRoute: to.path || '',
                targetRouteName: to.name === undefined ? '' : String(to.name),
            },
        })
    })

    app.use(createPinia())
    app.use(router)
    app.use(i18n)

    app.mount('#app')
}
