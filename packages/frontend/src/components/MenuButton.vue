<script setup lang="ts">
import { computed, nextTick, ref, onMounted, onUnmounted, useId } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useStateStore } from '@/stores/state'
import PwaInstallButton from '@/components/PwaInstallButton.vue'
import AppleInstallDialog from '@/components/AppleInstallDialog.vue'
import MenuGroup from '@/components/menu/MenuGroup.vue'
import {
    GROUP_ICONS,
    ITEM_ICONS,
    LEGAL_ITEMS,
    NAVIGATION_ITEMS,
    type MenuGroupName,
} from '@/components/menu/menu-items'
import { usePwaInstallButton } from '@/composables/usePwaInstallButton'
import { useSessionLifecycle } from '@/composables/useSessionLifecycle'
import { usePreferences } from '@/composables/usePreferences'
import UiIcon from '@/components/ui/UiIcon.vue'
import { SIGNED_IN_HOME } from '@/utils/navigation-target'

// feat-296 (Р13): the Dashboard item, for whoever is signed in outside a recovery session (the
// header model decides).
const props = withDefaults(defineProps<{ dashboard?: boolean }>(), { dashboard: false })

const router = useRouter()
const route = useRoute()
const { t } = useI18n()
const onDashboard = computed(() => route.name === 'Dashboard')
const stateStore = useStateStore()
const { logout: logoutSession } = useSessionLifecycle()
const preferences = usePreferences()

const isMenuOpen = ref(false)

const isLoggingOut = ref(false)
// feat-283 (Р13): the server kept the session through every repeat of the sign-out. The menu
// stays open with the status, and Logout tries again.
const logoutKept = ref(false)

// The accordion: one group open at a time (feat-311: each MenuGroup only reports a click).
const openGroup = ref<MenuGroupName | null>('navigation')

const toggleGroup = (group: MenuGroupName) => {
    openGroup.value = openGroup.value === group ? null : group
}

// PWA install. feat-292: the menu hides once closed, so the hamburger takes the focus before
// the Apple dialog opens; the dialog gives it back there when it closes.
const { isInstallAvailable, applePlatform, appleDialogOpen, installApp } = usePwaInstallButton(
    () => {
        closeMenu()
    },
    () => {
        menuButton.value?.focus()
    },
)

// feat-279: the id for aria-controls, the hamburger to return the focus to.
const menuId = useId()
const menuButton = ref<HTMLButtonElement | null>(null)
const dropdown = ref<HTMLElement | null>(null)

const toggleMenu = () => {
    isMenuOpen.value = !isMenuOpen.value
    if (isMenuOpen.value) {
        // The first item of the opened menu takes the focus.
        void nextTick(() => {
            dropdown.value?.querySelector<HTMLElement>('button:not([disabled])')?.focus()
        })
    }
}

const closeMenu = () => {
    isMenuOpen.value = false
}

// Escape closes the menu and returns the focus to the hamburger.
const handleKeydown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !isMenuOpen.value) return
    closeMenu()
    menuButton.value?.focus()
}

// A click outside the menu closes it.
const handleClickOutside = (event: MouseEvent) => {
    const target = event.target as HTMLElement
    if (isMenuOpen.value && !target.closest('.menu-container')) {
        closeMenu()
    }
}

onMounted(() => {
    window.addEventListener('click', handleClickOutside)
    window.addEventListener('keydown', handleKeydown)
})

onUnmounted(() => {
    window.removeEventListener('click', handleClickOutside)
    window.removeEventListener('keydown', handleKeydown)
})

const goTo = (path: string) => {
    closeMenu()
    void router.push(path)
}

const toggleMode = () => {
    void preferences.toggleDarkMode()
    closeMenu()
}

const logout = async () => {
    isLoggingOut.value = true

    try {
        // Р13: the server kept the session through every repeat; the user is still signed in.
        logoutKept.value = !(await logoutSession())
    } finally {
        isLoggingOut.value = false
        if (!logoutKept.value) closeMenu()
    }
}
</script>

<template>
    <div class="menu-container">
        <AppleInstallDialog
            v-if="appleDialogOpen && applePlatform !== null"
            :platform="applePlatform"
            @close="appleDialogOpen = false"
        />

        <button
            ref="menuButton"
            type="button"
            class="menu-button"
            :aria-label="isMenuOpen ? t('menu.close') : t('menu.open')"
            :aria-expanded="isMenuOpen"
            :aria-controls="menuId"
            aria-haspopup="true"
            @click.stop="toggleMenu"
        >
            <UiIcon class="menu-icon" name="menu" :size="20" />
        </button>

        <div :id="menuId" ref="dropdown" class="dropdown-menu" :class="{ show: isMenuOpen }">
            <!-- Install App: always on top when available. -->
            <PwaInstallButton v-if="isInstallAvailable" @install="installApp" />
            <div v-if="isInstallAvailable" class="menu-divider"></div>

            <MenuGroup
                :open="openGroup === 'navigation'"
                :label="t('menu.navigation')"
                :icon="GROUP_ICONS.navigation"
                @toggle="toggleGroup('navigation')"
            >
                <button
                    v-if="props.dashboard"
                    type="button"
                    class="menu-item"
                    :aria-current="onDashboard ? 'page' : undefined"
                    @click="goTo(SIGNED_IN_HOME)"
                >
                    <UiIcon name="layout-grid" :size="20" />
                    {{ t('menu.dashboard') }}
                </button>
                <button
                    v-for="item in NAVIGATION_ITEMS"
                    :key="item.path"
                    type="button"
                    class="menu-item"
                    @click="goTo(item.path)"
                >
                    <svg
                        xmlns="http://www.w3.org/2000/svg"
                        viewBox="0 0 24 24"
                        width="20"
                        height="20"
                        fill="currentColor"
                    >
                        <path :d="item.icon" />
                    </svg>
                    {{ t(item.labelKey) }}
                </button>
            </MenuGroup>

            <div class="menu-divider"></div>

            <MenuGroup
                :open="openGroup === 'account'"
                :label="t('menu.accountGroup')"
                :icon="GROUP_ICONS.account"
                @toggle="toggleGroup('account')"
            >
                <button type="button" class="menu-item" @click="goTo('/account')">
                    <svg
                        xmlns="http://www.w3.org/2000/svg"
                        viewBox="0 0 24 24"
                        width="20"
                        height="20"
                        fill="currentColor"
                    >
                        <path :d="ITEM_ICONS.myAccount" />
                    </svg>
                    {{ t('menu.myAccount') }}
                </button>
                <button type="button" class="menu-item" @click="toggleMode">
                    <svg
                        xmlns="http://www.w3.org/2000/svg"
                        viewBox="0 0 24 24"
                        width="20"
                        height="20"
                        fill="currentColor"
                    >
                        <path
                            :d="stateStore.darkMode ? ITEM_ICONS.darkMode : ITEM_ICONS.lightMode"
                        />
                    </svg>
                    {{ stateStore.darkMode ? t('menu.lightTheme') : t('menu.darkTheme') }}
                </button>
            </MenuGroup>

            <div class="menu-divider"></div>

            <MenuGroup
                :open="openGroup === 'legal'"
                :label="t('menu.legal')"
                :icon="GROUP_ICONS.legal"
                @toggle="toggleGroup('legal')"
            >
                <button
                    v-for="item in LEGAL_ITEMS"
                    :key="item.path"
                    type="button"
                    class="menu-item"
                    @click="goTo(item.path)"
                >
                    <svg
                        xmlns="http://www.w3.org/2000/svg"
                        viewBox="0 0 24 24"
                        width="20"
                        height="20"
                        fill="currentColor"
                    >
                        <path :d="item.icon" />
                    </svg>
                    {{ t(item.labelKey) }}
                </button>
            </MenuGroup>

            <div class="menu-divider"></div>

            <p v-if="logoutKept" class="logout-status" role="status" data-testid="logout-kept">
                {{ t('auth.logoutUnfinished') }}
            </p>

            <!-- Logout: always at the bottom. -->
            <button
                type="button"
                class="menu-item logout-item"
                @click.prevent="logout"
                :disabled="isLoggingOut"
            >
                <svg
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 24 24"
                    width="20"
                    height="20"
                    fill="currentColor"
                >
                    <path :d="ITEM_ICONS.logout" />
                </svg>
                <span v-if="isLoggingOut">{{ t('menu.loggingOut') }}</span>
                <span v-else>{{ t('menu.logout') }}</span>
            </button>
        </div>
    </div>
</template>

<style scoped>
.menu-container {
    position: relative;
    z-index: 2;
}

.menu-button {
    /* feat-295 (Р8): a neutral control of the header, as its Back button. */
    background: transparent;
    border: none;
    color: var(--text-primary);
    height: 36px;
    width: 36px;
    border-radius: 10px;
    cursor: pointer;
    transition: background-color 0.15s ease;
    display: inline-flex;
    align-items: center;
    justify-content: center;
}

.menu-button:hover,
.menu-button[aria-expanded='true'] {
    background-color: var(--surface-2);
}

.menu-button:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
}

/* Стили для выпадающего меню */
.dropdown-menu {
    position: absolute;
    top: calc(100% + 12px);
    right: 0;
    width: 220px;
    max-height: 80vh;
    overflow-y: auto;
    background-color: var(--bg-secondary);
    border: none;
    border-radius: 12px;
    box-shadow: var(--shadow-md);
    z-index: 1200;
    opacity: 0;
    transform: translateY(-10px);
    visibility: hidden;
    transition: all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275);
    padding: 6px 0;
}

.dropdown-menu.show {
    opacity: 1;
    transform: translateY(0);
    visibility: visible;
    /* feat-279: visible at once on open, so the first item can take the focus; the fade stays. */
    transition:
        opacity 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275),
        transform 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275),
        visibility 0s;
}

/* Разделитель */
.menu-divider {
    height: 1px;
    background-color: var(--border-color);
    margin: 4px 12px;
    opacity: 0.5;
}

/* Элемент меню */
.menu-item {
    display: flex;
    align-items: center;
    gap: 9px;
    width: calc(100% - 12px);
    text-align: left;
    padding: 7px 10px;
    background: none;
    border: none;
    cursor: pointer;
    /* feat-279: not `all`: a transition of the inherited `visibility` kept an item hidden for a
       moment after the menu opened, and Tab skipped it. */
    transition:
        background-color 0.15s cubic-bezier(0.4, 0, 0.2, 1),
        transform 0.15s cubic-bezier(0.4, 0, 0.2, 1),
        box-shadow 0.15s cubic-bezier(0.4, 0, 0.2, 1);
    color: var(--text-primary);
    border-radius: 6px;
    margin: 1px 6px;
    font-weight: 400;
    font-size: var(--font-size-sm);
    position: relative;
    overflow: hidden;
    transform: translateY(0) scale(1);
}

.menu-item.install-app {
    color: var(--accent-text);
    font-weight: 600;
    font-size: var(--font-size-base);
}

.logout-status {
    margin: 4px 12px;
    padding: 8px 10px;
    border-radius: 6px;
    background: var(--danger-bg, rgba(185, 28, 28, 0.08));
    color: var(--danger-text);
    font-size: var(--font-size-xs);
}

.menu-item.logout-item {
    color: var(--danger-text);
    font-size: var(--font-size-base);
    font-weight: 500;
}

.menu-item:hover {
    background-color: var(--accent-light);
    transform: translateY(-1px) scale(1.02);
    box-shadow: var(--shadow-sm);
}

/* feat-296 (Р13): the current page (the Dashboard item on /dashboard). */
.menu-item[aria-current='page'] {
    background-color: var(--accent-light);
    color: var(--accent-text);
    font-weight: 600;
}

.menu-item:active {
    transform: translateY(1px) scale(0.98);
    transition: all 0.1s cubic-bezier(0.4, 0, 0.2, 1);
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);
}

.menu-item::before {
    content: '';
    position: absolute;
    top: 50%;
    left: 50%;
    width: 0;
    height: 0;
    background: rgba(0, 0, 0, 0.1);
    border-radius: 50%;
    transform: translate(-50%, -50%);
    transition:
        width 0.3s ease,
        height 0.3s ease;
}

.menu-item:active::before {
    width: 200px;
    height: 200px;
}

.menu-item:disabled {
    opacity: 0.6;
    cursor: not-allowed;
    transform: none;
}

.menu-item:disabled:hover {
    background-color: transparent;
    transform: none;
}

.menu-item:disabled::before {
    display: none;
}

@media (max-width: 767.98px) {
    /* A 44px touch target on a phone (Р6). */
    .menu-button {
        width: 44px;
        height: 44px;
    }
}
</style>
