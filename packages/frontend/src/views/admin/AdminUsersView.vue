<script setup lang="ts">
import { useDateFormat } from '@/composables/useDateFormat'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { ROLES, type Role } from 'shared/access'
import RoleChangeDialog from '@/components/admin/RoleChangeDialog.vue'
import MfaResetDialog from '@/components/admin/MfaResetDialog.vue'
import { useUserStore } from '@/stores/user'
import { ROLE_TONES, canChangeRoleOf, roleLabelKey } from '@/views/admin/role-options'
import UiBadge from '@/components/ui/UiBadge.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiDataTable, { type UiDataTableColumn } from '@/components/ui/UiDataTable.vue'
import UiPageHeader from '@/components/ui/UiPageHeader.vue'
import AdminFilterBar from '@/components/admin/AdminFilterBar.vue'
import AdminUserDetailModal from '@/components/admin/AdminUserDetailModal.vue'
import { useAdminUserDetailModal } from '@/composables/useAdminUserDetailModal'
import { adminContracts } from 'shared/contracts'
import type { AdminUserListItem } from 'shared/responses'
import { usePagedList } from '@/composables/usePagedList'

interface UserFilters {
    userId: string
    dateFrom: string
    dateTo: string
}

const PAGE_LIMIT = 100

const { t } = useI18n()

const COLUMNS = computed<UiDataTableColumn[]>(() => [
    { key: 'id', label: t('admin.users.columns.id'), class: 'cell-id' },
    { key: 'name', label: t('admin.users.columns.name') },
    { key: 'email', label: t('admin.users.columns.email'), class: 'cell-email' },
    {
        key: 'registeredAt',
        label: t('admin.users.columns.registeredAt'),
        class: 'cell-nowrap',
    },
    { key: 'role', label: t('admin.users.columns.role'), class: 'cell-role' },
    { key: 'actions', label: t('admin.users.columns.actions'), hideLabel: true },
])

// The filters of the form, and the ones the list reads: they meet on "Search" (the role select
// applies at once).
const filters = ref<UserFilters>({ userId: '', dateFrom: '', dateTo: '' })
const applied = ref<UserFilters>({ ...filters.value })
const roleFilter = ref<Role | ''>('')

// The list is paged by the id of the last user shown; `total` rides on every page.
const list = usePagedList(
    adminContracts.users,
    () => ({
        query: {
            limit: PAGE_LIMIT,
            userId: applied.value.userId.trim(),
            dateFrom: applied.value.dateFrom,
            dateTo: applied.value.dateTo,
            ...(roleFilter.value !== '' ? { role: roleFilter.value } : {}),
        },
    }),
    { fallbackMessage: t('admin.users.loadError') },
)
const users = list.items
const total = computed(() => list.extras.value?.total ?? 0)
const { hasMore, loading, loadingMore } = list
const error = computed(() => list.error.value?.message ?? null)
const { isModalOpen, selectedUser, detailLoading, detailError, openUserModal, closeModal } =
    useAdminUserDetailModal()

// The role column and filter; the change-role action needs users.roles.assign and
// a target the delegation policy allows. The detail needs users.sensitive.read, the
// history audit.read.account.
const userStore = useUserStore()
const canOpenDetail = computed(() => userStore.can('users.sensitive.read'))
const canReadLog = computed(() => userStore.can('audit.read.account'))
const roleTarget = ref<AdminUserListItem | null>(null)
// The MFA reset of another account needs users.mfa.reset (the admin's).
const mfaTarget = ref<AdminUserListItem | null>(null)
const notice = ref<string | null>(null)
const mayResetMfa = (user: AdminUserListItem): boolean =>
    userStore.can('users.mfa.reset') && userStore.user?.id !== user.id
function onMfaReset(message: string) {
    mfaTarget.value = null
    notice.value = message
}

function mayChangeRole(user: AdminUserListItem): boolean {
    const me = userStore.user
    if (me === null || !userStore.can('users.roles.assign')) return false
    return canChangeRoleOf({ id: me.id, role: me.role }, user)
}

function openDetail(id: string) {
    if (canOpenDetail.value) void openUserModal(id)
}

// The list shown is the selection of the role filter; a row whose new role no longer matches it
// leaves the list at once. A page asked for before the change would bring the old row or total
// back, so the change reads the current selection again (it aborts the older read), without
// hiding the table meanwhile.
function onRoleChanged(role: Role) {
    const target = roleTarget.value
    roleTarget.value = null
    if (target === null) return
    if (roleFilter.value !== '' && roleFilter.value !== role) {
        const before = users.value.length
        list.items.value = users.value.filter((user) => user.id !== target.id)
        if (list.items.value.length < before) {
            list.extras.value = { ...list.extras.value, total: Math.max(0, total.value - 1) }
        }
    } else {
        list.items.value = users.value.map((user) =>
            user.id === target.id ? { ...user, role } : user,
        )
    }
    void list.reload({ quiet: true })
}

const sameFilters = (a: UserFilters, b: UserFilters): boolean =>
    a.userId === b.userId && a.dateFrom === b.dateFrom && a.dateTo === b.dateTo

/** Reads the first page for these filters: a change reads by itself, no change reads again. */
function applyFilters(next: UserFilters, role: Role | '' = roleFilter.value) {
    const changed = !sameFilters(next, applied.value) || role !== roleFilter.value
    if (!changed) {
        void list.reload()
        return
    }
    applied.value = next
    roleFilter.value = role
}

function search() {
    applyFilters({ ...filters.value })
}

function resetFilters() {
    filters.value = { userId: '', dateFrom: '', dateTo: '' }
    applyFilters({ ...filters.value }, '')
}

// In the time zone of the profile, or of the browser.
const { formatDateTime: formatDate } = useDateFormat()
</script>

<template>
    <div class="admin-page admin-users">
        <UiPageHeader :title="t('admin.users.title')" :subtitle="t('admin.users.subtitle')">
            <template #actions>
                <span class="admin-page__meta">{{
                    t('admin.users.loaded', { count: users.length, total })
                }}</span>
            </template>
        </UiPageHeader>

        <AdminFilterBar
            v-model="filters"
            :from-label="t('admin.users.registeredFrom')"
            :to-label="t('admin.users.registeredTo')"
            :loading="loading"
            @submit="search"
            @reset="resetFilters"
        />

        <label class="admin-users__role-filter">
            <span>{{ t('admin.users.role') }}</span>
            <select v-model="roleFilter" name="role">
                <option value="">{{ t('admin.users.anyRole') }}</option>
                <option v-for="role in ROLES" :key="role" :value="role">
                    {{ t(roleLabelKey(role)) }}
                </option>
            </select>
        </label>

        <!-- Above the table card, which scrolls its rows: after the table it was out of
             sight with a long list. -->
        <div
            v-if="!loading && error !== null && users.length > 0"
            class="admin-page__state admin-users__inline"
        >
            {{ error }}
        </div>
        <!-- The live region stays; only its text changes (one added together with its text is
             often not announced). Empty, it takes no room. -->
        <div
            class="admin-users__notice"
            :class="{ 'admin-users__inline': notice !== null }"
            role="status"
            data-testid="mfa-reset-notice"
        >
            {{ notice ?? '' }}
        </div>

        <div v-if="!loading && error !== null && users.length === 0" class="admin-page__state">
            {{ error }}
        </div>

        <UiDataTable
            v-else
            :columns="COLUMNS"
            :rows="users"
            :row-key="(user) => user.id"
            :loading="loading"
            :loading-label="t('admin.users.loading')"
            :empty-title="t('admin.users.empty')"
            :clickable="canOpenDetail"
            :has-more="hasMore"
            :loading-more="loadingMore"
            :more-label="t('admin.table.loadMore')"
            :more-loading-label="t('admin.table.loadingMore')"
            test-id="users"
            @row-click="(user) => openDetail(user.id)"
            @load-more="list.loadMore()"
        >
            <template #cell-registeredAt="{ row }">{{ formatDate(row.registeredAt) }}</template>
            <template #cell-role="{ row }">
                <UiBadge :tone="ROLE_TONES[row.role]">{{ t(roleLabelKey(row.role)) }}</UiBadge>
            </template>
            <template #cell-actions="{ row }">
                <div class="cell-actions">
                    <UiButton
                        v-if="mayChangeRole(row)"
                        size="sm"
                        class="role-btn"
                        @click.stop="roleTarget = row"
                    >
                        {{ t('admin.users.changeRole') }}
                    </UiButton>
                    <UiButton
                        v-if="mayResetMfa(row)"
                        size="sm"
                        class="role-btn"
                        data-testid="mfa-reset"
                        @click.stop="mfaTarget = row"
                    >
                        {{ t('admin.users.resetMfa') }}
                    </UiButton>
                    <!-- What was done to this account, in the audit log. -->
                    <router-link
                        v-if="canReadLog"
                        class="audit-link"
                        :to="{ path: '/admin/audit-log', query: { targetUserId: row.id } }"
                        @click.stop
                    >
                        {{ t('admin.users.log') }}
                    </router-link>
                </div>
            </template>
        </UiDataTable>

        <AdminUserDetailModal
            :open="isModalOpen"
            :loading="detailLoading"
            :error="detailError"
            :user="selectedUser"
            @close="closeModal"
        />
        <RoleChangeDialog
            v-if="userStore.user?.role !== undefined"
            :open="roleTarget !== null"
            :actor-role="userStore.user.role"
            :target="roleTarget"
            @close="roleTarget = null"
            @changed="onRoleChanged"
        />
        <MfaResetDialog
            :open="mfaTarget !== null"
            :target="mfaTarget"
            @close="mfaTarget = null"
            @done="onMfaReset"
        />
    </div>
</template>

<style scoped>
/* The page column, the table card and the cells are in assets/admin.css. */
.admin-users__role-filter {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    margin: 0 0 var(--space-4);
    font-size: var(--font-size-base);
}

.admin-users__role-filter select {
    min-height: 2.25rem;
    padding: 0 var(--space-3);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-control);
    background-color: var(--surface-0);
    color: var(--text-primary);
    font: inherit;
}

.admin-users__role-filter select:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
}

.cell-nowrap {
    white-space: nowrap;
}

.cell-actions {
    display: flex;
    gap: var(--space-2);
    align-items: center;
}

.admin-users__inline {
    margin: 0 0 var(--space-3);
}

.admin-users__notice {
    font-size: var(--font-size-base);
}

.audit-link {
    color: var(--accent-text);
    font-size: var(--font-size-sm);
}
</style>
