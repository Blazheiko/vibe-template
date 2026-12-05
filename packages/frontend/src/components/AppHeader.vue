<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import MenuButton from '@/components/MenuButton.vue'
import NotificationBell from '@/components/notifications/NotificationBell.vue'
import UiIcon from '@/components/ui/UiIcon.vue'
import { useWebSocketConnection } from '@/composables/useWebSocketConnection'
import { connectionIndicator, type HeaderModel } from '@/utils/header-model'
import { resolveBackTarget, SIGNED_IN_HOME } from '@/utils/navigation-target'

// feat-295 (Р4, Р6, Р8, Р10): the one header of the application. App.vue picks the variant
// (header-model.ts) and loads this component only where a header is shown.
const props = defineProps<{ model: HeaderModel }>()

const router = useRouter()
const route = useRoute()
const { t } = useI18n()

const signedIn = computed(() => props.model.variant !== 'public')

// vue-router keeps the previous entry of the tab in history.state: read again on every route.
const previousEntry = ref<unknown>(null)
watch(
    () => route.fullPath,
    () => {
        const state = window.history.state as { back?: unknown } | null
        previousEntry.value = state?.back ?? null
    },
    { immediate: true },
)
const backTarget = computed(() =>
    resolveBackTarget({ back: previousEntry.value, signedIn: signedIn.value }),
)
// An anonymous visitor with no page of the application to go back to goes home.
const backIsHome = computed(() => !signedIn.value && backTarget.value.kind === 'replace')
const backLabel = computed(() => (backIsHome.value ? t('header.home') : t('header.back')))

const goBack = () => {
    const target = backTarget.value
    if (target.kind === 'back') router.back()
    else void router.replace(target.to)
}

const exitAdmin = () => {
    void router.push(SIGNED_IN_HOME)
}

const { statusWebSocket, hasOpenedInSession } = useWebSocketConnection()
const indicator = computed(() =>
    props.model.connection
        ? connectionIndicator(statusWebSocket.value, hasOpenedInSession.value)
        : null,
)
const indicatorText = computed(() =>
    indicator.value === null ? '' : t(`header.connection.${indicator.value}`),
)
</script>

<template>
    <!-- data-socket: the socket's state for tests that wait for it (the pill shows only problems). -->
    <header
        class="app-header"
        :class="`app-header--${model.variant}`"
        data-testid="app-header"
        :data-socket="model.connection ? statusWebSocket.toLowerCase() : undefined"
    >
        <div class="header-content">
            <div class="left-side">
                <!-- feat-279: the text is hidden on narrow screens, the aria-label keeps the name. -->
                <button
                    v-if="model.back"
                    type="button"
                    class="header-button back-button"
                    data-testid="header-back"
                    :aria-label="backLabel"
                    @click="goBack"
                >
                    <UiIcon :name="backIsHome ? 'home' : 'chevron-left'" :size="20" />
                    <span class="header-button__text">{{ backLabel }}</span>
                </button>
                <button
                    v-if="model.variant === 'admin'"
                    type="button"
                    class="header-button back-button"
                    data-testid="admin-exit"
                    :aria-label="t('header.exitAdmin')"
                    @click="exitAdmin"
                >
                    <UiIcon name="chevron-left" :size="20" />
                    <span class="header-button__text">{{ t('header.exitAdmin') }}</span>
                </button>
                <RouterLink :to="model.home" class="brand" :aria-label="t('header.home')">
                    <img src="/favicon.svg" alt="" width="28" height="28" />
                </RouterLink>
                <span v-if="model.variant === 'admin'" class="header-title">
                    {{ t('header.adminTitle') }}
                </span>
            </div>

            <div class="right-side">
                <div
                    v-if="indicator !== null"
                    class="connection-status"
                    :class="`connection-status--${indicator}`"
                    role="status"
                    data-testid="connection-status"
                    :title="t('header.connection.status', { status: indicatorText })"
                >
                    <span class="connection-status__dot" aria-hidden="true"></span>
                    <span class="connection-status__text">{{ indicatorText }}</span>
                </div>

                <nav v-if="model.nav" class="main-nav">
                    <RouterLink
                        to="/support"
                        class="header-button nav-item"
                        active-class="nav-item--active"
                        :title="t('header.support')"
                    >
                        <UiIcon name="help-circle" :size="18" />
                        <span>{{ t('header.support') }}</span>
                    </RouterLink>
                </nav>

                <NotificationBell v-if="model.bell" />

                <MenuButton v-if="model.menu" :dashboard="model.dashboardItem" />
            </div>
        </div>
    </header>
</template>

<style scoped>
/* Р8: a neutral surface; the palette's accent only on the active item and the focus. feat-350
   (Р2): sticky at the top of the window, the page passes under its translucent background. */
.app-header {
    flex-shrink: 0;
    position: sticky;
    top: 0;
    z-index: 300;
    width: 100%;
    height: var(--header-height);
    display: flex;
    align-items: center;
    background-color: color-mix(in srgb, var(--surface-1) 88%, transparent);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    border-bottom: 1px solid var(--border-subtle);
    color: var(--text-primary);
}

.header-content {
    width: 100%;
    max-width: 1400px;
    height: 100%;
    margin: 0 auto;
    padding: 0 12px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
}

.left-side,
.right-side {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.right-side {
    justify-content: flex-end;
}

/* Р6: 36px high, no fill at rest, a neutral fill on hover, the focus ring of the palette. */
.header-button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 36px;
    min-width: 36px;
    padding: 0 10px 0 6px;
    border: none;
    border-radius: 10px;
    background: transparent;
    color: var(--text-primary);
    font-size: 0.875rem;
    font-weight: 500;
    line-height: 1;
    white-space: nowrap;
    text-decoration: none;
    cursor: pointer;
    transition:
        background-color 0.15s ease,
        color 0.15s ease;
}

.header-button:hover {
    background-color: var(--surface-2);
}

.header-button:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
}

.header-button .ui-icon {
    transition: transform 0.15s ease;
}

.back-button:hover .ui-icon,
.back-button:focus-visible .ui-icon {
    transform: translateX(-2px);
}

.brand {
    display: inline-flex;
    align-items: center;
    border-radius: 8px;
}

.brand:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
}

.brand img {
    display: block;
    width: 28px;
    height: 28px;
    border-radius: 7px;
}

.header-title {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.main-nav {
    display: flex;
}

.nav-item {
    color: var(--text-secondary);
    padding: 0 10px;
}

.nav-item:hover {
    color: var(--text-primary);
}

.nav-item--active {
    background-color: var(--accent-light);
    color: var(--accent-text);
}

/* Р10: shown only while the connection is lost. */
.connection-status {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 26px;
    padding: 0 10px;
    border-radius: var(--radius-full);
    background-color: var(--surface-2);
    color: var(--text-secondary);
    font-size: 0.75rem;
    font-weight: 500;
    white-space: nowrap;
}

.connection-status__dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background-color: var(--danger-color);
}

.connection-status--reconnecting .connection-status__dot {
    background-color: var(--warning-color);
    animation: pulse 2s infinite;
}

@keyframes pulse {
    0%,
    100% {
        opacity: 1;
    }
    50% {
        opacity: 0.4;
    }
}

@media (prefers-reduced-motion: reduce) {
    .connection-status--reconnecting .connection-status__dot {
        animation: none;
    }

    .header-button .ui-icon {
        transition: none;
    }
}

/* The text of Back shows from 768px; below it the button is a 44px touch target. */
@media (max-width: 767.98px) {
    .header-content {
        padding: 0 8px;
    }

    .header-button__text {
        display: none;
    }

    .back-button {
        justify-content: center;
        width: 44px;
        height: 44px;
        padding: 0;
    }

    .main-nav {
        display: none;
    }
}
</style>
