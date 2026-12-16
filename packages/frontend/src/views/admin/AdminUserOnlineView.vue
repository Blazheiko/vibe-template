<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import AdminUserDetailModal from '@/components/admin/AdminUserDetailModal.vue'
import UiBadge from '@/components/ui/UiBadge.vue'
import UiPageHeader from '@/components/ui/UiPageHeader.vue'
import { useAdminUserDetailModal } from '@/composables/useAdminUserDetailModal'
import { adminOnlineUsersApi } from '@/endpoints'
import { useEventBus } from '@/utils/event-bus'
import { useUserStore } from '@/stores/user'
import type { AdminOnlineUserListItem } from 'shared/responses'

const { t } = useI18n()
const eventBus = useEventBus()
const userStore = useUserStore()
// The detail (phone, IP of the connections) needs users.sensitive.read.
const canOpenDetail = computed(() => userStore.can('users.sensitive.read'))

function openDetail(id: string) {
    if (canOpenDetail.value) void openUserModal(id)
}

const reload = () => {
    void loadUsers()
}

const users = ref<AdminOnlineUserListItem[]>([])
const loading = ref(false)
const error = ref<string | null>(null)

const { isModalOpen, selectedUser, detailLoading, detailError, openUserModal, closeModal } =
    useAdminUserDetailModal()

function compareBigIntIdsDesc(a: { id: string }, b: { id: string }): number {
    const left = BigInt(a.id)
    const right = BigInt(b.id)
    if (right > left) return 1
    if (right < left) return -1
    return 0
}

async function loadUsers() {
    loading.value = true
    error.value = null

    const res = await adminOnlineUsersApi.list()
    loading.value = false

    if (res.data?.status === 'success') {
        users.value = [...res.data.items].sort(compareBigIntIdsDesc)
        return
    }

    users.value = []
    error.value = res.error?.message ?? t('admin.online.loadError')
}

function upsertUser(user: AdminOnlineUserListItem) {
    const updated = [...users.value]
    const index = updated.findIndex((item) => item.id === user.id)
    if (index >= 0) {
        updated[index] = user
    } else {
        updated.unshift(user)
    }
    users.value = updated.sort(compareBigIntIdsDesc)
}

function removeUser(id: string) {
    users.value = users.value.filter((user) => user.id !== id)
    if (selectedUser.value?.id === id) {
        selectedUser.value = {
            ...selectedUser.value,
            appType: null,
            connections: [],
            isOnline: false,
            userAgent: null,
        }
    }
}

function formatAppType(appType: 'web' | 'pwa' | null): string {
    if (appType === null) return '—'
    return appType.toUpperCase()
}

const handleUpsert = (user: AdminOnlineUserListItem) => {
    upsertUser(user)
}

const handleRemove = ({ id }: { id: string }) => {
    removeUser(id)
}

onMounted(() => {
    eventBus.on('admin_user_online_upsert', handleUpsert)
    eventBus.on('admin_user_online_remove', handleRemove)
    eventBus.on('admin_online_reload', reload)
    void loadUsers()
})

onUnmounted(() => {
    eventBus.off('admin_user_online_upsert', handleUpsert)
    eventBus.off('admin_user_online_remove', handleRemove)
    eventBus.off('admin_online_reload', reload)
})
</script>

<template>
    <div class="admin-page admin-online">
        <UiPageHeader :title="t('admin.online.title')" :subtitle="t('admin.online.subtitle')">
            <template #actions>
                <span class="admin-page__meta">{{
                    t('admin.online.onlineNow', { count: users.length })
                }}</span>
            </template>
        </UiPageHeader>

        <div v-if="loading" class="admin-page__state">{{ t('admin.online.loading') }}</div>
        <div v-else-if="error !== null" class="admin-page__state">{{ error }}</div>

        <div v-else class="table-wrap">
            <table class="admin-table">
                <thead>
                    <tr>
                        <th>{{ t('admin.online.columns.id') }}</th>
                        <th>{{ t('admin.online.columns.name') }}</th>
                        <th>{{ t('admin.online.columns.email') }}</th>
                        <th>{{ t('admin.online.columns.appType') }}</th>
                    </tr>
                </thead>
                <tbody>
                    <tr
                        v-for="user in users"
                        :key="user.id"
                        class="admin-table__row"
                        :class="{ 'admin-table__row--static': !canOpenDetail }"
                        @click="openDetail(user.id)"
                    >
                        <td class="cell-id">{{ user.id }}</td>
                        <td>{{ user.name }}</td>
                        <td class="cell-email">{{ user.email }}</td>
                        <td>
                            <UiBadge>{{ formatAppType(user.appType) }}</UiBadge>
                        </td>
                    </tr>
                    <tr v-if="users.length === 0">
                        <td colspan="4" class="empty-row">{{ t('admin.online.empty') }}</td>
                    </tr>
                </tbody>
            </table>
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
