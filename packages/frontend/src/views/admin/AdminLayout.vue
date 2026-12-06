<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useAdminChannel } from '@/composables/useAdminChannel'
import { useUserStore } from '@/stores/user'
import { useEventBus } from '@/utils/event-bus'
import { adminPagesFor } from '@/views/admin/admin-pages'

const route = useRoute()
const userStore = useUserStore()
const eventBus = useEventBus()

// feat-240 (Р10): only the pages the role may see. feat-295 (Р4): the title and the way out of
// the admin area are in the app header (its `admin` variant).
const navItems = computed(() => adminPagesFor(userStore.user?.role))

// feat-240 (Р8): the online updates follow users.read and the socket; after a paused channel is
// joined again the online list is read again.
useAdminChannel(() => {
    eventBus.emit('admin_online_reload')
})
</script>

<template>
    <div class="admin-shell">
        <div class="admin-body">
            <nav class="admin-sidebar">
                <router-link
                    v-for="item in navItems"
                    :key="item.path"
                    :to="item.path"
                    class="admin-sidebar__item"
                    :class="{ 'admin-sidebar__item--active': route.path.startsWith(item.path) }"
                >
                    <svg
                        v-if="item.icon === 'kb'"
                        width="16"
                        height="16"
                        viewBox="0 0 16 16"
                        fill="none"
                        aria-hidden="true"
                    >
                        <circle cx="8" cy="8" r="6.5" stroke="currentColor" stroke-width="1.4" />
                        <path
                            d="M8 7v5M8 5v1"
                            stroke="currentColor"
                            stroke-width="1.4"
                            stroke-linecap="round"
                        />
                    </svg>
                    <svg
                        v-if="item.icon === 'users'"
                        width="16"
                        height="16"
                        viewBox="0 0 16 16"
                        fill="none"
                        aria-hidden="true"
                    >
                        <circle cx="5.5" cy="5" r="2.2" stroke="currentColor" stroke-width="1.4" />
                        <circle cx="11.2" cy="6" r="1.8" stroke="currentColor" stroke-width="1.4" />
                        <path
                            d="M1.5 13c0-2.1 1.8-3.5 4-3.5s4 1.4 4 3.5"
                            stroke="currentColor"
                            stroke-width="1.4"
                            stroke-linecap="round"
                        />
                        <path
                            d="M9.2 12.8c.2-1.5 1.4-2.6 3.1-2.6 1 0 1.8.2 2.2.7"
                            stroke="currentColor"
                            stroke-width="1.4"
                            stroke-linecap="round"
                        />
                    </svg>
                    <svg
                        v-if="item.icon === 'online-users'"
                        width="16"
                        height="16"
                        viewBox="0 0 16 16"
                        fill="none"
                        aria-hidden="true"
                    >
                        <circle cx="6" cy="5" r="2.4" stroke="currentColor" stroke-width="1.4" />
                        <path
                            d="M2 13c0-2.2 1.8-3.6 4-3.6s4 1.4 4 3.6"
                            stroke="currentColor"
                            stroke-width="1.4"
                            stroke-linecap="round"
                        />
                        <circle cx="12.5" cy="12.5" r="2.3" fill="currentColor" />
                    </svg>
                    <svg
                        v-if="item.icon === 'history-online'"
                        width="16"
                        height="16"
                        viewBox="0 0 16 16"
                        fill="none"
                        aria-hidden="true"
                    >
                        <circle cx="8" cy="8" r="6.2" stroke="currentColor" stroke-width="1.4" />
                        <path
                            d="M8 4.5v3.8l2.5 1.5"
                            stroke="currentColor"
                            stroke-width="1.4"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                        />
                    </svg>
                    <svg
                        v-if="item.icon === 'audit-log'"
                        width="16"
                        height="16"
                        viewBox="0 0 16 16"
                        fill="none"
                        aria-hidden="true"
                    >
                        <rect
                            x="3"
                            y="2"
                            width="10"
                            height="12"
                            rx="1.5"
                            stroke="currentColor"
                            stroke-width="1.4"
                        />
                        <path
                            d="M5.5 5.5h5M5.5 8h5M5.5 10.5h3"
                            stroke="currentColor"
                            stroke-width="1.4"
                            stroke-linecap="round"
                        />
                    </svg>
                    {{ item.label }}
                </router-link>
            </nav>

            <main class="admin-content">
                <router-view />
            </main>
        </div>
    </div>
</template>

<style scoped>
.admin-shell {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    width: 100%;
    background-color: var(--bg-primary);
    color: var(--text-primary);
    overflow: hidden;
}

.admin-body {
    display: flex;
    flex: 1;
    min-height: 0;
    overflow: hidden;
}

.admin-sidebar {
    width: 220px;
    min-width: 220px;
    background-color: var(--bg-secondary);
    border-right: 1px solid var(--border-color);
    padding: 16px 12px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    overflow-y: auto;
}

.admin-sidebar__item {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 9px 12px;
    border-radius: 8px;
    color: var(--text-primary);
    font-size: 0.875rem;
    text-decoration: none;
    transition:
        background-color 0.15s,
        color 0.15s;
}

.admin-sidebar__item:hover {
    background-color: var(--accent-light);
    color: var(--accent-text);
}

/* feat-306: the current item keeps its fill on hover (the hover rule above outranked it). */
.admin-sidebar__item--active,
.admin-sidebar__item--active:hover {
    background-color: var(--accent-color);
    color: var(--on-accent);
    font-weight: 500;
}

.admin-sidebar__item--active:hover {
    background-color: var(--accent-hover);
}

.admin-sidebar__item:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
}

.admin-content {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
    overflow-y: auto;
    padding: var(--space-6);
}

@media (max-width: 900px) {
    .admin-content {
        padding: var(--space-4);
    }
}

/* feat-301: on a phone the sidebar is a strip of tabs above the page, which keeps its width. */
@media (max-width: 767.98px) {
    .admin-body {
        flex-direction: column;
    }

    .admin-sidebar {
        flex-direction: row;
        flex-shrink: 0;
        width: auto;
        min-width: 0;
        padding: var(--space-2) var(--space-3);
        border-right: none;
        border-bottom: 1px solid var(--border-color);
        overflow-x: auto;
        overflow-y: hidden;
    }

    .admin-sidebar__item {
        flex-shrink: 0;
        white-space: nowrap;
    }
}

/* feat-350 (Р7): the admin area is an ownScroll page, so its print is its own. The shell and the
   main area drop their window-high box and their scrolling, so the page prints to its end; the
   side navigation is not printed. The table card is in assets/admin.css. */
@media print {
    .admin-shell,
    .admin-body,
    .admin-content {
        height: auto;
        overflow: visible;
    }

    .admin-sidebar {
        display: none;
    }
}
</style>

<style src="../../assets/admin.css"></style>
