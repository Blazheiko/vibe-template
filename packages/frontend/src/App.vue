<script setup lang="ts">
// Главный компонент приложения
import { onMounted, ref, computed, onBeforeUnmount, watch, defineAsyncComponent } from 'vue'
import { takePostSignInTarget } from '@/utils/post-sign-in-target'
import { isPublicAddress } from '@/utils/route-path'
import { resolveSignedInTarget } from '@/utils/navigation-target'
import { useI18n } from 'vue-i18n'
import { usePushStore } from '@/stores/push'
import { useStateStore } from '@/stores/state'
import { useUserStore } from '@/stores/user'
import { useRouter, useRoute } from 'vue-router'
import { mainApi } from '@/utils/api'
import { setCurrentUserIdProvider } from '@/utils/base-api'
import { useEventBus } from '@/utils/event-bus'
import ReauthDialog from '@/components/account/ReauthDialog.vue'
import UpdateNotification from '@/components/UpdateNotification.vue'
import ChunkLoadNotice from '@/components/ChunkLoadNotice.vue'
import AiDisclosureBanner from '@/components/AiDisclosureBanner.vue'
import { useWebSocketConnection } from '@/composables/useWebSocketConnection'
import { useSessionLifecycle } from '@/composables/useSessionLifecycle'
import { useProfileSync } from '@/composables/useProfileSave'
import { useAccessSync } from '@/composables/useAccessSync'
import { applyLocalePreference } from '@/composables/useLocale'
import { hasResponseError, isUnauthorizedError } from '@/utils/response-normalizer'
import { headerModel } from '@/utils/header-model'

// feat-295 (Р4): the header is its own chunk; /login has none, so its cold start does not load it.
const AppHeader = defineAsyncComponent(() => import('@/components/AppHeader.vue'))

const { t } = useI18n()
const router = useRouter()
const route = useRoute()
const userStore = useUserStore()
const pushStore = usePushStore()
// CSRF recovery checks a refreshed session against the user the UI shows.
setCurrentUserIdProvider(() => userStore.user?.id ?? null)
const isLoading = ref(true)

const stateStore = useStateStore()
const eventBus = useEventBus()
const { websocketOpen } = useWebSocketConnection()
const { redirectToLogin } = useSessionLifecycle()

// feat-232: the preferences of whoever is signed in (the device's own otherwise), and the
// interface language they choose: profile, then browser, then English (Р7).
useProfileSync()
// feat-240 (Р8): the role in this tab follows the server; a page it may no longer see is left.
useAccessSync(router)
watch(
    () => stateStore.locale,
    (locale) => {
        void applyLocalePreference(locale)
    },
    { immediate: true },
)

const hasUpdate = ref(false)

const handleUpdateAvailable = () => {
    hasUpdate.value = true
}

const refreshApp = () => {
    window.location.reload()
}

const dismissUpdate = () => {
    hasUpdate.value = false
}

// feat-245 (Р15): an action needs a new sign-in; come back to `returnTo` afterwards.
const onSignInAgain = (returnTo: string): void => {
    void redirectToLogin(returnTo)
}

// Объявляем функции заранее
const onReauthorize = async () => {
    console.error('onReauthorize')
    await redirectToLogin()
}

// feat-295 (Р4): one header for every page but the sign-in page; its variant follows the route
// and the session.
const header = computed(() =>
    headerModel({
        hideHeader: route.meta.hideHeader === true,
        admin: route.matched.some((record) => record.meta.requiresStaff === true),
        dashboard: route.name === 'Dashboard',
        signedIn: userStore.user !== null,
        // Not only null: a partial answer (a test double) can leave it undefined.
        recovery: Boolean(userStore.recovery),
    }),
)

// feat-293 (Р1): every page scrolls in `.app-main` under the header, except a page with its own
// scroll container (route meta `ownScroll`).
const hasOwnScroll = computed(() => route.meta.ownScroll === true)

const systemDark =
    typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: dark)')
        : undefined
const onSystemDarkChange = (e: MediaQueryListEvent) => {
    stateStore.setSystemDark(e.matches)
}

// mitt ignores handler results: start the async handlers without awaiting them.
const onInitAppEvent = () => {
    void initializeApp()
}
const onUnauthorizedEvent = () => {
    void onReauthorize()
}

// Определяем тему при загрузке приложения
onMounted(async () => {
    // Р13 (feat-232): the store follows the system theme only while no theme is chosen.
    // feat-291: a named listener, given back on unmount.
    systemDark?.addEventListener('change', onSystemDarkChange)

    // Block the router guard until initializeApp completes
    userStore.resetReady()

    await initializeApp()
    isLoading.value = false
    eventBus.on('init_app', onInitAppEvent)
    eventBus.on('unauthorized', onUnauthorizedEvent)
    eventBus.on('sign_in_again', onSignInAgain)
    eventBus.on('update_available', handleUpdateAvailable)
})

// Удаляем слушатель при размонтировании компонента
onBeforeUnmount(() => {
    systemDark?.removeEventListener('change', onSystemDarkChange)
    eventBus.off('init_app', onInitAppEvent)
    eventBus.off('unauthorized', onUnauthorizedEvent)
    eventBus.off('sign_in_again', onSignInAgain)
    eventBus.off('update_available', handleUpdateAvailable)
})

// Обработка broadcast событий теперь происходит в useBroadcastHandler composable

const initializeApp = async () => {
    try {
        const { data, error } = await mainApi.init()
        const url = window.location.href
        const routePath = new URL(url).pathname
        // feat-284: the route the address resolves to says whether it is public (meta.public),
        // an unknown address included (the catch-all page). feat-211: through the normalized
        // path, so `/Reset-Password/` resolves to the public reset page.
        const isPublicPath = isPublicAddress(router, routePath)

        if (error) {
            console.error('Error in initialization:', error)
            if (isUnauthorizedError(data, error.transportCode)) {
                // The session is known to be anonymous: the device's own look (feat-232).
                userStore.markAnonymous()
                if (!isPublicPath) await redirectToLogin()
            }
            return null
        } else if (data && !hasResponseError(data) && data.status === 'ok' && data.user) {
            userStore.setInitUser(data.user)
            // feat-245 (Р8): a recovery session has no WebSocket and only the recovery wizard.
            userStore.setRecovery(data.recovery ?? null)
            if (data.recovery !== undefined) {
                // Р13: whatever the address says, the recovery wizard of the account page.
                const target = resolveSignedInTarget({
                    redirectQuery: undefined,
                    storedOAuthTarget: null,
                    recovery: true,
                    kind: 'start',
                })
                if (routePath !== target) void router.push(target)
                return null
            }
            if (!data.wsUrl || !data.wsToken) return null
            stateStore.setStorageConfig({
                cdnUrl: data.storage?.cdnUrl ?? '',
                s3Prefix: data.storage?.s3Prefix ?? '',
                s3StaticDataPrefix: data.storage?.s3StaticDataPrefix ?? '',
                s3DynamicDataPrefix: data.storage?.s3DynamicDataPrefix ?? '',
            })
            // const routeName = route.name

            // console.log(`Data in initialization: route - ${String(routeName)}, path - ${routePath}`)

            if (routePath === '/' || routePath === '/login' || routePath === '/register') {
                // Р13: a start with a valid session on a sign-in page, the return of an OAuth
                // sign-in (`/?oauth=success`) included: a safe `?redirect=`, then the target kept
                // in the tab across the OAuth round trip (feat-154), then the dashboard. This is
                // the one navigation of an OAuth return; Login.vue only clears its query.
                void router.push(
                    resolveSignedInTarget({
                        redirectQuery: route.query.redirect,
                        storedOAuthTarget: takePostSignInTarget(),
                        recovery: false,
                        kind: route.query.oauth === 'success' ? 'oauth' : 'start',
                    }),
                )
            }

            websocketOpen(data.wsUrl, data.wsToken)
            // A subscription another account left in this browser is removed here, not only
            // when the account page is opened (feat-148).
            void pushStore.ensurePushSubscriptionsLoaded()
        }
    } catch (error) {
        console.error('Error in initialization:', error)
    } finally {
        userStore.markReady()
    }
}
</script>

<template>
    <div class="app-container">
        <div v-if="isLoading" class="loader-container">
            <div class="loader"></div>
            <p>{{ t('app.loading') }}</p>
        </div>
        <template v-else>
            <AppHeader v-if="header !== null" :model="header" />
            <div
                :class="['app-main', { 'app-main--own-scroll': hasOwnScroll }]"
                data-testid="app-main"
            >
                <router-view />
            </div>
            <!-- feat-245 (Р15): the one step-up dialog of every sensitive action. -->
            <ReauthDialog />
        </template>

        <UpdateNotification v-if="hasUpdate" @refresh="refreshApp" @dismiss="dismissUpdate" />
        <ChunkLoadNotice />

        <!-- AI disclosure banner (shown once per user until dismissed) -->
        <AiDisclosureBanner v-if="userStore.user" :user-id="userStore.user.id" />
    </div>
</template>

<style>
:root {
    --box-shadow: var(--shadow-sm);
    --border-radius: 12px;
    --content-max-width: 800px;
    --app-font-size: 16px;
    --app-font-scale: 1;
    --glass-bg: rgba(255, 255, 255, 0.8);
    --glass-border: rgba(255, 255, 255, 0.3);
}

:root.dark-theme {
    --glass-bg: rgba(30, 41, 59, 0.8);
    --glass-border: rgba(255, 255, 255, 0.1);
}

* {
    margin: 0;
    padding: 0;
    box-sizing: border-box;
}

html,
body {
    width: 100%;
    height: 100dvh;
    overflow: hidden;
    margin: 0;
    padding: 0;
    overscroll-behavior: none;
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
}

html {
    font-size: var(--app-font-size);
}

body {
    font-family:
        'Inter',
        -apple-system,
        BlinkMacSystemFont,
        'Segoe UI',
        Roboto,
        Helvetica,
        Arial,
        sans-serif,
        'Apple Color Emoji',
        'Segoe UI Emoji',
        'Segoe UI Symbol';
    background-color: var(--background-color);
    color: var(--text-color);
    line-height: 1.5;
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
    -webkit-text-size-adjust: 100%;
    text-size-adjust: 100%;
    font-size: 1rem;
}

#app {
    height: 100dvh;
    width: 100%;
    position: relative;
    display: flex;
    flex-direction: column;
    overflow: hidden;
}

.app-container {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
}

/* feat-293 (Р1): the one scroll container of a page; the header above it stays in place. */
.app-main {
    flex: 1;
    min-height: 0;
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
}

/* The page scrolls itself (meta.ownScroll) and takes the height of the area under the header. */
.app-main--own-scroll {
    display: flex;
    flex-direction: column;
    overflow: hidden;
}

/* An anchor (`/account#sessions`) is not pressed against the top edge of the area. */
.app-main [id] {
    scroll-margin-top: 16px;
}

button {
    font-family: inherit;
}

a {
    color: var(--primary-color);
    text-decoration: none;
}

h1,
h2,
h3,
h4,
h5,
h6 {
    font-weight: 600;
    line-height: 1.3;
}

img,
svg {
    max-width: 100%;
    height: auto;
}

textarea,
input {
    font-family: inherit;
    font-size: inherit;
}

/* Глобальные утилитарные классы */
.container {
    width: 100%;
    max-width: var(--content-max-width);
    margin: 0 auto;
    padding: 0 20px;
}

@media (max-width: 768px) {
    :root {
        --content-max-width: 100%;
    }

    body {
        font-size: 0.9375rem;
    }

    .container {
        padding: 0 16px;
    }

    h1 {
        font-size: calc(24px * var(--app-font-scale, 1));
    }

    h2 {
        font-size: calc(20px * var(--app-font-scale, 1));
    }

    h3 {
        font-size: calc(18px * var(--app-font-scale, 1));
    }
}

.loader-container {
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    background-color: var(--background-color);
    z-index: 9999;
}

.loader {
    width: 48px;
    height: 48px;
    border: 5px solid var(--primary-color);
    border-bottom-color: transparent;
    border-radius: 50%;
    display: inline-block;
    box-sizing: border-box;
    animation: rotation 1s linear infinite;
    margin-bottom: 16px;
}

.loader-container p {
    color: var(--text-color);
    font-size: calc(18px * var(--app-font-scale, 1));
    font-weight: 500;
}

@keyframes rotation {
    0% {
        transform: rotate(0deg);
    }
    100% {
        transform: rotate(360deg);
    }
}
</style>
