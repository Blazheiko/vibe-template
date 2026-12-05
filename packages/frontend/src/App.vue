<script setup lang="ts">
// Главный компонент приложения
import { onMounted, ref, computed, onBeforeUnmount, watch, defineAsyncComponent } from 'vue'
import { takePostSignInTarget } from '@/utils/post-sign-in-target'
import { isPublicAddress, normalizeRoutePath } from '@/utils/route-path'
import { isSignInPage, resolveSignedInTarget, signedInHome } from '@/utils/navigation-target'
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

// feat-350 (Р1, Р3): every page scrolls in the window under the sticky header, except a page with
// its own scroll areas (route meta `ownScroll`), which gets the height under the header.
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
            return
        } else if (data && !hasResponseError(data) && data.status === 'ok' && data.user) {
            userStore.setInitUser(data.user)
            // feat-245 (Р8): a recovery session has no WebSocket and only the recovery wizard.
            userStore.setRecovery(data.recovery ?? null)
            if (data.recovery !== undefined) {
                // Р13: whatever the address says, the recovery wizard of the account page.
                const target = signedInHome(true)
                if (normalizeRoutePath(routePath) !== target) void router.push(target)
                return
            }
            if (!data.wsUrl || !data.wsToken) return
            stateStore.setStorageConfig({
                cdnUrl: data.storage?.cdnUrl ?? '',
                s3Prefix: data.storage?.s3Prefix ?? '',
                s3StaticDataPrefix: data.storage?.s3StaticDataPrefix ?? '',
                s3DynamicDataPrefix: data.storage?.s3DynamicDataPrefix ?? '',
            })
            // const routeName = route.name

            // console.log(`Data in initialization: route - ${String(routeName)}, path - ${routePath}`)

            if (isSignInPage(routePath)) {
                // Р13: a start with a valid session on a sign-in page, the return of an OAuth
                // sign-in (`/?oauth=success`) included: a safe `?redirect=`, then the target kept
                // in the tab across the OAuth round trip (feat-154), then the dashboard. This is
                // the one navigation of an OAuth return; Login.vue only clears its query.
                void router.push(
                    resolveSignedInTarget({
                        redirectQuery: route.query.redirect,
                        storedOAuthTarget: takePostSignInTarget(),
                        recovery: false,
                        kind: 'start',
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
    <div :class="['app-container', { 'app-container--no-header': header === null }]">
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
/* feat-297: the page and element defaults live in styles.css; here only the app shell. */
#app {
    min-height: 100dvh;
    width: 100%;
    position: relative;
    display: flex;
    flex-direction: column;
}

/* feat-350 (Р1, Р2): no overflow here; a scroll container on an ancestor would break the sticky
   header. --app-header-offset is the room under the header for the height of an ownScroll page
   and the top of pinned elements; anchors land below the header through the scroll-padding-top
   of html (below). */
.app-container {
    --app-header-offset: var(--header-height);
    flex: 1;
    display: flex;
    flex-direction: column;
}

.app-container--no-header {
    --app-header-offset: 0px;
}

/* feat-350 (Р1): a plain wrapper of the page; the window scrolls. */
.app-main {
    flex: 1;
}

/* Р3: a page with its own scroll (meta.ownScroll) takes the height under the header and scrolls
   its own areas; the window does not scroll. `flex: none`: with `flex: 1` of `.app-main` the
   container would take its content's height (#app has only a min-height) instead of this one. */
.app-main--own-scroll {
    flex: none;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    height: calc(100dvh - var(--app-header-offset));
}

/* Р5: the sticky header is the scroll padding of the window, so an anchor (`/account#sessions`)
   lands below it, not under it, and a page's own scrollIntoView does too. Scroll anchoring also
   counts the window from below the padding: with the offset on the anchor alone (scroll-margin), it
   picked its anchor in the tail of the section above, hidden under the header, and a section above
   that shrank once its data loaded moved the anchor under the header. The router's jump
   (scroll-restore.ts) reads both values, as scrollIntoView does. A page without the header
   (`/`, `/login`) has no padding; an engine without `:has()` keeps it there, where nothing has an
   anchor to scroll to. */
html {
    scroll-padding-top: var(--header-height);
}

html:has(.app-container--no-header) {
    scroll-padding-top: 0px;
}

/* An anchor is not pressed against the header. */
.app-main [id] {
    scroll-margin-top: var(--space-4);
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

.loader-container p {
    color: var(--text-color);
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-medium);
}
</style>
