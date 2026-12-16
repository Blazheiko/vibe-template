<script setup lang="ts">
import { useDateFormat } from '@/composables/useDateFormat'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import AdminFilterBar from '@/components/admin/AdminFilterBar.vue'
import AdminUserDetailModal from '@/components/admin/AdminUserDetailModal.vue'
import UiBadge from '@/components/ui/UiBadge.vue'
import UiDataTable, { type UiDataTableColumn } from '@/components/ui/UiDataTable.vue'
import UiPageHeader from '@/components/ui/UiPageHeader.vue'
import { useAdminUserDetailModal } from '@/composables/useAdminUserDetailModal'
import { adminContracts } from 'shared/contracts'
import { usePagedList } from '@/composables/usePagedList'

interface HistoryFilters {
    userId: string
    dateFrom: string
    dateTo: string
}

const PAGE_LIMIT = 100

const { t } = useI18n()

const COLUMNS = computed<UiDataTableColumn[]>(() => [
    { key: 'userId', label: t('admin.history.columns.userId'), class: 'cell-id' },
    { key: 'name', label: t('admin.history.columns.name') },
    { key: 'email', label: t('admin.history.columns.email'), class: 'cell-email' },
    { key: 'appType', label: t('admin.history.columns.appType') },
    {
        key: 'connectedAt',
        label: t('admin.history.columns.connectedAt'),
        class: 'cell-nowrap',
    },
    {
        key: 'disconnectedAt',
        label: t('admin.history.columns.disconnectedAt'),
        class: 'cell-nowrap',
    },
    {
        key: 'connectionDurationMs',
        label: t('admin.history.columns.duration'),
        class: 'cell-nowrap',
    },
    { key: 'closeCode', label: t('admin.history.columns.closeCode') },
    { key: 'isFirstConnection', label: t('admin.history.columns.first') },
    { key: 'isLastConnection', label: t('admin.history.columns.last') },
])

// The filters of the form, and the ones the list reads: they meet on "Search".
const filters = ref<HistoryFilters>({ userId: '', dateFrom: '', dateTo: '' })
const applied = ref<HistoryFilters>({ ...filters.value })

// The history is paged by the id of the last record shown; `total` rides on every page.
const list = usePagedList(
    adminContracts.onlineHistory,
    () => ({
        query: {
            limit: PAGE_LIMIT,
            ...(applied.value.userId.trim() !== '' ? { userId: applied.value.userId.trim() } : {}),
            ...(applied.value.dateFrom !== '' ? { dateFrom: applied.value.dateFrom } : {}),
            ...(applied.value.dateTo !== '' ? { dateTo: applied.value.dateTo } : {}),
        },
    }),
    { fallbackMessage: t('admin.history.loadError') },
)
const records = list.items
const total = computed(() => list.extras.value?.total ?? 0)
const { hasMore, loading, loadingMore } = list
const error = computed(() => list.error.value?.message ?? null)

const { isModalOpen, selectedUser, detailLoading, detailError, openUserModal, closeModal } =
    useAdminUserDetailModal()

const sameFilters = (a: HistoryFilters, b: HistoryFilters): boolean =>
    a.userId === b.userId && a.dateFrom === b.dateFrom && a.dateTo === b.dateTo

/** Reads the first page for these filters: a change reads by itself, no change reads again. */
function applyFilters() {
    if (sameFilters(filters.value, applied.value)) {
        void list.reload()
        return
    }
    applied.value = { ...filters.value }
}

function resetFilters() {
    filters.value = { userId: '', dateFrom: '', dateTo: '' }
    applyFilters()
}

// In the time zone of the profile, or of the browser.
const { formatDateTime: formatDate } = useDateFormat()

function formatDuration(value: number | null, disconnectedAt: string | null): string {
    if (disconnectedAt === null) return t('admin.history.active')
    if (value === null) return '—'

    const totalSeconds = Math.max(0, Math.floor(value / 1000))
    const hours = Math.floor(totalSeconds / 3600)
    const minutes = Math.floor((totalSeconds % 3600) / 60)
    const seconds = totalSeconds % 60

    if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`
    if (minutes > 0) return `${minutes}m ${seconds}s`
    return `${seconds}s`
}

function formatAppType(appType: 'web' | 'pwa' | null): string {
    if (appType === null) return '—'
    return appType.toUpperCase()
}
</script>

<template>
    <div class="admin-page admin-history">
        <UiPageHeader :title="t('admin.history.title')" :subtitle="t('admin.history.subtitle')">
            <template #actions>
                <span class="admin-page__meta">{{
                    t('admin.history.loaded', { count: records.length, total })
                }}</span>
            </template>
        </UiPageHeader>

        <AdminFilterBar
            v-model="filters"
            :from-label="t('admin.history.connectedFrom')"
            :to-label="t('admin.history.connectedTo')"
            :loading="loading"
            :busy="loadingMore"
            @submit="applyFilters"
            @reset="resetFilters"
        />

        <div v-if="!loading && error !== null && records.length === 0" class="admin-page__state">
            {{ error }}
        </div>

        <UiDataTable
            v-else
            :columns="COLUMNS"
            :rows="records"
            :row-key="(record) => record.id"
            :loading="loading"
            :loading-label="t('admin.history.loading')"
            :empty-title="t('admin.history.empty')"
            clickable
            :has-more="hasMore"
            :loading-more="loadingMore"
            :more-label="t('admin.table.loadMore')"
            :more-loading-label="t('admin.table.loadingMore')"
            test-id="history"
            @row-click="(record) => openUserModal(record.userId)"
            @load-more="list.loadMore()"
        >
            <template #cell-appType="{ row }">
                <UiBadge>{{ formatAppType(row.appType) }}</UiBadge>
            </template>
            <template #cell-connectedAt="{ row }">{{ formatDate(row.connectedAt) }}</template>
            <template #cell-disconnectedAt="{ row }">{{ formatDate(row.disconnectedAt) }}</template>
            <template #cell-connectionDurationMs="{ row }">
                {{ formatDuration(row.connectionDurationMs, row.disconnectedAt) }}
            </template>
            <template #cell-closeCode="{ row }">{{ row.closeCode ?? '—' }}</template>
            <template #cell-isFirstConnection="{ row }">
                <UiBadge :tone="row.isFirstConnection ? 'success' : 'neutral'">
                    {{ row.isFirstConnection ? t('admin.history.yes') : t('admin.history.no') }}
                </UiBadge>
            </template>
            <template #cell-isLastConnection="{ row }">
                <UiBadge v-if="row.isLastConnection === null">—</UiBadge>
                <UiBadge v-else :tone="row.isLastConnection ? 'success' : 'neutral'">
                    {{ row.isLastConnection ? t('admin.history.yes') : t('admin.history.no') }}
                </UiBadge>
            </template>
            <template v-if="error !== null" #footer>
                <div class="admin-page__state admin-history__inline">{{ error }}</div>
            </template>
        </UiDataTable>

        <AdminUserDetailModal
            :open="isModalOpen"
            :loading="detailLoading"
            :error="detailError"
            :user="selectedUser"
            @close="closeModal"
        />
    </div>
</template>

<style scoped>
/* The page column, the table card and the cells are in assets/admin.css. */
.cell-nowrap {
    white-space: nowrap;
}

.admin-history__inline {
    padding: var(--space-3) var(--space-4) 0;
}
</style>
