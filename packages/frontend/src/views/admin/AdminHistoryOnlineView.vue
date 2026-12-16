<script setup lang="ts">
import { useDateFormat } from '@/composables/useDateFormat'
import { computed, ref } from 'vue'
import AdminFilterBar from '@/components/admin/AdminFilterBar.vue'
import AdminUserDetailModal from '@/components/admin/AdminUserDetailModal.vue'
import UiBadge from '@/components/ui/UiBadge.vue'
import UiButton from '@/components/ui/UiButton.vue'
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
    { fallbackMessage: 'Failed to load online history' },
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
    if (disconnectedAt === null) return 'Active'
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
        <UiPageHeader
            title="History Online"
            subtitle="Socket connection history with newest records first"
        >
            <template #actions>
                <span class="admin-page__meta">Loaded: {{ records.length }} / {{ total }}</span>
            </template>
        </UiPageHeader>

        <AdminFilterBar
            v-model="filters"
            from-label="Connected from"
            to-label="Connected to"
            :loading="loading"
            :busy="loadingMore"
            @submit="applyFilters"
            @reset="resetFilters"
        />

        <div v-if="loading" class="admin-page__state">Loading history...</div>
        <div v-else-if="error !== null && records.length === 0" class="admin-page__state">
            {{ error }}
        </div>

        <div v-else class="table-wrap">
            <table class="admin-table">
                <thead>
                    <tr>
                        <th>User ID</th>
                        <th>Name</th>
                        <th>Email</th>
                        <th>App Type</th>
                        <th>Connected At</th>
                        <th>Disconnected At</th>
                        <th>Duration</th>
                        <th>Close Code</th>
                        <th>First</th>
                        <th>Last</th>
                    </tr>
                </thead>
                <tbody>
                    <tr
                        v-for="record in records"
                        :key="record.id"
                        class="admin-table__row"
                        @click="openUserModal(record.userId)"
                    >
                        <td class="cell-id">{{ record.userId }}</td>
                        <td>{{ record.name }}</td>
                        <td class="cell-email">{{ record.email }}</td>
                        <td>
                            <UiBadge>{{ formatAppType(record.appType) }}</UiBadge>
                        </td>
                        <td class="cell-nowrap">{{ formatDate(record.connectedAt) }}</td>
                        <td class="cell-nowrap">{{ formatDate(record.disconnectedAt) }}</td>
                        <td class="cell-nowrap">
                            {{ formatDuration(record.connectionDurationMs, record.disconnectedAt) }}
                        </td>
                        <td>{{ record.closeCode ?? '—' }}</td>
                        <td>
                            <UiBadge :tone="record.isFirstConnection ? 'success' : 'neutral'">
                                {{ record.isFirstConnection ? 'Yes' : 'No' }}
                            </UiBadge>
                        </td>
                        <td>
                            <UiBadge v-if="record.isLastConnection === null">—</UiBadge>
                            <UiBadge v-else :tone="record.isLastConnection ? 'success' : 'neutral'">
                                {{ record.isLastConnection ? 'Yes' : 'No' }}
                            </UiBadge>
                        </td>
                    </tr>
                    <tr v-if="records.length === 0">
                        <td colspan="10" class="empty-row">No history found</td>
                    </tr>
                </tbody>
            </table>

            <div
                v-if="error !== null && records.length > 0"
                class="admin-page__state admin-history__inline"
            >
                {{ error }}
            </div>

            <div v-if="hasMore" class="load-more-wrap">
                <UiButton variant="primary" :loading="loadingMore" @click="list.loadMore()">
                    {{ loadingMore ? 'Loading...' : 'Load more' }}
                </UiButton>
            </div>
        </div>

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
