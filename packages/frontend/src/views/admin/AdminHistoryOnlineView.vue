<script setup lang="ts">
import { useDateFormat } from '@/composables/useDateFormat'
import { computed, onMounted, ref } from 'vue'
import AdminFilterBar from '@/components/admin/AdminFilterBar.vue'
import AdminUserDetailModal from '@/components/admin/AdminUserDetailModal.vue'
import UiBadge from '@/components/ui/UiBadge.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiPageHeader from '@/components/ui/UiPageHeader.vue'
import { useAdminUserDetailModal } from '@/composables/useAdminUserDetailModal'
import { adminOnlineHistoryApi } from '@/utils/api'
import { isInvalidCursor } from '@/utils/cursor-page'
import type { AdminOnlineHistoryListItem } from 'shared/responses'
import { getResponseMessage } from '@/utils/response-normalizer'

interface HistoryFilters {
    userId: string
    dateFrom: string
    dateTo: string
}

const PAGE_LIMIT = 100

const records = ref<AdminOnlineHistoryListItem[]>([])
const total = ref(0)
const nextCursor = ref<string | null>(null)
// More pages follow while the server hands out a cursor.
const hasMore = computed(() => nextCursor.value !== null)
const loading = ref(false)
const loadingMore = ref(false)
const error = ref<string | null>(null)

const filters = ref<HistoryFilters>({
    userId: '',
    dateFrom: '',
    dateTo: '',
})

const { isModalOpen, selectedUser, detailLoading, detailError, openUserModal, closeModal } =
    useAdminUserDetailModal()

function getFilterParams(cursor?: string) {
    return {
        limit: PAGE_LIMIT,
        ...(cursor !== undefined && cursor !== '' ? { cursor } : {}),
        ...(filters.value.userId.trim() !== '' ? { userId: filters.value.userId.trim() } : {}),
        ...(filters.value.dateFrom !== '' ? { dateFrom: filters.value.dateFrom } : {}),
        ...(filters.value.dateTo !== '' ? { dateTo: filters.value.dateTo } : {}),
    }
}

async function loadHistory(reset = false) {
    if (reset) {
        loading.value = true
    } else {
        loadingMore.value = true
    }
    error.value = null

    const res = await adminOnlineHistoryApi.list(
        getFilterParams(reset ? undefined : (nextCursor.value ?? undefined)),
    )

    loading.value = false
    loadingMore.value = false

    // A cursor the server no longer reads (a release in between): the first page again.
    if (!reset && isInvalidCursor(res)) {
        void loadHistory(true)
        return
    }

    if (res.data?.status === 'success') {
        records.value = reset ? res.data.items : [...records.value, ...res.data.items]
        total.value = res.data.total
        nextCursor.value = res.data.nextCursor
        return
    }

    if (reset) {
        records.value = []
        total.value = 0
        nextCursor.value = null
    }

    error.value = getResponseMessage(
        res.data,
        res.error?.message ?? 'Failed to load online history',
    )
}

function applyFilters() {
    void loadHistory(true)
}

function resetFilters() {
    filters.value = {
        userId: '',
        dateFrom: '',
        dateTo: '',
    }
    void loadHistory(true)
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

onMounted(() => {
    void loadHistory(true)
})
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
                <UiButton variant="primary" :loading="loadingMore" @click="loadHistory(false)">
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
