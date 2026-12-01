<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import NotificationItem from '@/components/notifications/NotificationItem.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiEmptyState from '@/components/ui/UiEmptyState.vue'
import UiIcon from '@/components/ui/UiIcon.vue'
import UiPageHeader from '@/components/ui/UiPageHeader.vue'
import UiSkeleton from '@/components/ui/UiSkeleton.vue'
import { useNotificationsStore } from '@/stores/notifications'

// feat-236 (Р11): the history of the user's notifications, all or the unread ones, with "show
// more". While it is mounted the list counts as open, so every recovery point reads it again.
// feat-300 (story 61): a card with skeleton rows while the first page loads and an empty state.
// The page scrolls in `.app-main` like any other (Р1), so it has no scroll box of its own.
const { t } = useI18n()
const route = useRoute()
const store = useNotificationsStore()

const SKELETON_ROWS = 4

const notice = computed(() => {
    const value = route.query.notice
    return value === 'gone' || value === 'error' ? value : null
})

onMounted(() => {
    store.openList('page')
})
onBeforeUnmount(() => {
    store.closeList('page')
})
</script>

<template>
    <div class="notifications-page">
        <UiPageHeader :title="t('notifications.title')">
            <template #actions>
                <UiButton
                    size="sm"
                    :disabled="store.unreadCount === 0 || store.items.length === 0"
                    data-testid="notifications-page-mark-all"
                    @click="store.markAllRead('page')"
                >
                    {{ t('notifications.markAllRead') }}
                </UiButton>
            </template>
        </UiPageHeader>

        <p
            v-if="notice !== null"
            class="form-message status-warning"
            role="status"
            data-testid="notifications-notice"
        >
            {{ t(`notifications.notice.${notice}`) }}
        </p>

        <section class="notifications-panel">
            <div class="tabs" role="tablist">
                <button
                    type="button"
                    role="tab"
                    :aria-selected="!store.unreadOnly"
                    :class="{ active: !store.unreadOnly }"
                    data-testid="notifications-tab-all"
                    @click="store.setUnreadOnly(false)"
                >
                    {{ t('notifications.all') }}
                </button>
                <button
                    type="button"
                    role="tab"
                    :aria-selected="store.unreadOnly"
                    :class="{ active: store.unreadOnly }"
                    data-testid="notifications-tab-unread"
                    @click="store.setUnreadOnly(true)"
                >
                    {{ t('notifications.unread') }}
                    <span v-if="store.unreadCount > 0" class="count">{{ store.badge }}</span>
                </button>
            </div>

            <div
                v-if="store.loadFailed && !store.loaded"
                class="load-error"
                role="alert"
                data-testid="notifications-error"
            >
                <span>{{ t('notifications.errorLoad') }}</span>
                <UiButton size="sm" @click="store.readNow()">
                    {{ t('notifications.retry') }}
                </UiButton>
            </div>
            <div
                v-else-if="!store.loaded"
                class="skeleton-list"
                role="status"
                aria-busy="true"
                data-testid="notifications-loading"
            >
                <span class="visually-hidden">{{ t('notifications.loading') }}</span>
                <div v-for="row in SKELETON_ROWS" :key="row" class="skeleton-row">
                    <UiSkeleton shape="circle" width="0.5rem" height="0.5rem" />
                    <div class="skeleton-lines">
                        <UiSkeleton :width="row % 2 === 0 ? '45%' : '35%'" />
                        <UiSkeleton :width="row % 2 === 0 ? '85%' : '70%'" />
                        <UiSkeleton width="20%" height="0.75em" />
                    </div>
                </div>
            </div>
            <UiEmptyState
                v-else-if="store.items.length === 0"
                :title="
                    store.unreadOnly ? t('notifications.emptyUnread') : t('notifications.empty')
                "
                :description="
                    store.unreadOnly
                        ? t('notifications.emptyUnreadHint')
                        : t('notifications.emptyHint')
                "
                data-testid="notifications-empty"
            >
                <template #icon><UiIcon name="bell" :size="28" /></template>
            </UiEmptyState>
            <div v-else class="list" data-testid="notifications-list">
                <!-- feat-310: one list with stable keys. A row keeps its DOM node when a gap
                     appears above it, so the browser's scroll anchoring holds the position on
                     Back; the gaps are rows of their own, read on demand (feat-309). -->
                <template v-for="row in store.rows" :key="row.key">
                    <NotificationItem v-if="row.kind === 'item'" :item="row.item" />
                    <div v-else class="gap" data-testid="notifications-gap">
                        <UiButton
                            size="sm"
                            variant="ghost"
                            :disabled="store.loadingGap"
                            data-testid="notifications-gap-fill"
                            @click="store.fillGap(row.gap)"
                        >
                            {{ t('notifications.showMissed') }}
                        </UiButton>
                    </div>
                </template>
            </div>
        </section>

        <UiButton
            v-if="store.next !== null"
            class="more"
            :disabled="store.loadingMore"
            data-testid="notifications-more"
            @click="store.loadMore()"
        >
            {{ t('notifications.showMore') }}
        </UiButton>
    </div>
</template>

<style scoped>
.gap {
    display: flex;
    justify-content: center;
    padding: var(--space-2);
    border-bottom: 1px solid var(--border-subtle);
}

.notifications-page {
    box-sizing: border-box;
    width: 100%;
    max-width: 50rem;
    min-height: 100%;
    margin: 0 auto;
    padding: var(--space-8) var(--space-6) var(--space-12);
}

.notifications-page > .form-message {
    margin: 0 0 var(--space-4);
}

.notifications-panel {
    overflow: hidden;
    background-color: var(--surface-1);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-card);
    box-shadow: var(--shadow-xs);
}

.tabs {
    display: flex;
    gap: var(--space-1);
    padding: 0 var(--space-3);
    border-bottom: 1px solid var(--border-subtle);
}

.tabs button {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    margin-bottom: -1px;
    padding: var(--space-3);
    border: none;
    border-bottom: 2px solid transparent;
    background: none;
    color: var(--text-secondary);
    font-size: var(--font-size-base);
    font-weight: var(--font-weight-medium);
    cursor: pointer;
    transition:
        color var(--duration-fast) var(--ease-standard),
        border-color var(--duration-fast) var(--ease-standard);
}

.tabs button:hover {
    color: var(--text-primary);
}

.tabs button:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: -2px;
    border-radius: var(--radius-badge);
}

.tabs button.active {
    color: var(--accent-text);
    border-bottom-color: var(--accent-color);
}

.count {
    min-width: 1.25rem;
    padding: 0 var(--space-1);
    border-radius: var(--radius-badge);
    background-color: var(--accent-light);
    color: var(--accent-text);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
    line-height: 1.25rem;
    text-align: center;
}

.list :deep(.notification-item) {
    padding: var(--space-4) var(--space-5);
    border-bottom-color: var(--border-subtle);
}

.list :deep(.notification-item:last-child) {
    border-bottom: none;
}

.skeleton-row {
    display: flex;
    gap: 10px;
    padding: var(--space-4) var(--space-5);
    border-bottom: 1px solid var(--border-subtle);
}

.skeleton-row:last-child {
    border-bottom: none;
}

.skeleton-row > .ui-skeleton {
    margin-top: 6px;
}

.skeleton-lines {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: var(--space-2);
    min-width: 0;
}

.load-error {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: var(--space-5);
    color: var(--danger-text);
    font-size: var(--font-size-base);
}

.more {
    display: flex;
    margin: var(--space-4) auto 0;
}

@media (max-width: 767.98px) {
    .notifications-page {
        padding: var(--space-5) var(--space-4) var(--space-8);
    }

    .list :deep(.notification-item),
    .skeleton-row {
        padding: var(--space-3) var(--space-4);
    }
}
</style>
