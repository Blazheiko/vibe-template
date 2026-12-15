<script setup lang="ts">
import { useDateFormat } from '@/composables/useDateFormat'
import { computed, onMounted, ref } from 'vue'
import { ROLES, type Role } from 'shared/access'
import RoleChangeDialog from '@/components/admin/RoleChangeDialog.vue'
import MfaResetDialog from '@/components/admin/MfaResetDialog.vue'
import { useUserStore } from '@/stores/user'
import { ROLE_LABELS, ROLE_TONES, canChangeRoleOf } from '@/views/admin/role-options'
import UiBadge from '@/components/ui/UiBadge.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiPageHeader from '@/components/ui/UiPageHeader.vue'
import AdminFilterBar from '@/components/admin/AdminFilterBar.vue'
import AdminUserDetailModal from '@/components/admin/AdminUserDetailModal.vue'
import { useAdminUserDetailModal } from '@/composables/useAdminUserDetailModal'
import { adminUsersApi } from '@/utils/api'
import { isInvalidCursor } from '@/utils/cursor-page'
import type { AdminUserListItem } from 'shared/responses'
import { getResponseMessage } from '@/utils/response-normalizer'

interface UserFilters {
    userId: string
    dateFrom: string
    dateTo: string
}

const PAGE_LIMIT = 100

const users = ref<AdminUserListItem[]>([])
const total = ref(0)
// The list is paged by the id of the last user shown.
const nextCursor = ref<string | null>(null)
// More pages follow while the server hands out a cursor.
const hasMore = computed(() => nextCursor.value !== null)
const loading = ref(false)
const loadingMore = ref(false)
const error = ref<string | null>(null)
const { isModalOpen, selectedUser, detailLoading, detailError, openUserModal, closeModal } =
    useAdminUserDetailModal()

// The role column and filter; the change-role action needs users.roles.assign and
// a target the delegation policy allows. The detail needs users.sensitive.read, the
// history audit.read.account.
const userStore = useUserStore()
const roleFilter = ref<Role | ''>('')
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
// leaves the list at once. A page asked for before the change would bring the old row or total back, so the change starts a new generation
// and reads the current selection again, without hiding the table meanwhile.
function onRoleChanged(role: Role) {
    const target = roleTarget.value
    roleTarget.value = null
    if (target === null) return
    if (roleFilter.value !== '' && roleFilter.value !== role) {
        const before = users.value.length
        users.value = users.value.filter((user) => user.id !== target.id)
        if (users.value.length < before) total.value = Math.max(0, total.value - 1)
    } else {
        users.value = users.value.map((user) => (user.id === target.id ? { ...user, role } : user))
    }
    void loadUsers(true, { quiet: true })
}

const filters = ref<UserFilters>({
    userId: '',
    dateFrom: '',
    dateTo: '',
})

// Every first page starts a new generation; the answer of an older
// one (a page of the filters before the change) is dropped instead of replacing the list, the
// total and the cursor.
let generation = 0

/**
 * The first page (`reset`), or the next one after what is shown. `quiet` re-reads the first page
 * keeping the list on screen until the answer, and on a failure.
 */
async function loadUsers(reset = true, { quiet = false }: { quiet?: boolean } = {}) {
    if (reset) {
        generation += 1
        loading.value = !quiet
        loadingMore.value = false
    } else {
        loadingMore.value = true
    }
    const mine = generation
    error.value = null

    const cursor = reset ? undefined : (nextCursor.value ?? undefined)
    const res = await adminUsersApi.list({
        limit: PAGE_LIMIT,
        ...(cursor !== undefined ? { cursor } : {}),
        userId: filters.value.userId,
        dateFrom: filters.value.dateFrom,
        dateTo: filters.value.dateTo,
        ...(roleFilter.value !== '' ? { role: roleFilter.value } : {}),
    })
    if (mine !== generation) return

    loading.value = false
    loadingMore.value = false

    // A cursor the server no longer reads (a release in between): the first page again.
    if (!reset && isInvalidCursor(res)) {
        void loadUsers(true)
        return
    }

    if (res.data?.status === 'success') {
        users.value = reset ? res.data.items : [...users.value, ...res.data.items]
        total.value = res.data.total
        nextCursor.value = res.data.nextCursor
        return
    }

    // A failed next page or quiet re-read keeps what is shown; a failed first page shows nothing.
    if (reset && !quiet) {
        users.value = []
        total.value = 0
        nextCursor.value = null
    }
    error.value = getResponseMessage(res.data, res.error?.message ?? 'Failed to load users')
}

function resetFilters() {
    filters.value = {
        userId: '',
        dateFrom: '',
        dateTo: '',
    }
    roleFilter.value = ''
    void loadUsers()
}

// In the time zone of the profile, or of the browser.
const { formatDateTime: formatDate } = useDateFormat()

onMounted(() => {
    void loadUsers()
})
</script>

<template>
    <div class="admin-page admin-users">
        <UiPageHeader title="Users" subtitle="Latest registrations">
            <template #actions>
                <span class="admin-page__meta">Loaded: {{ users.length }} / {{ total }}</span>
            </template>
        </UiPageHeader>

        <AdminFilterBar
            v-model="filters"
            from-label="Registered from"
            to-label="Registered to"
            :loading="loading"
            @submit="loadUsers()"
            @reset="resetFilters"
        />

        <label class="admin-users__role-filter">
            <span>Role</span>
            <select v-model="roleFilter" name="role" @change="loadUsers()">
                <option value="">Any role</option>
                <option v-for="role in ROLES" :key="role" :value="role">
                    {{ ROLE_LABELS[role] }}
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

        <div v-if="loading" class="admin-page__state">Loading users...</div>
        <div v-else-if="error !== null && users.length === 0" class="admin-page__state">
            {{ error }}
        </div>

        <div v-else class="table-wrap">
            <table class="admin-table">
                <thead>
                    <tr>
                        <th>ID</th>
                        <th>Name</th>
                        <th>Email</th>
                        <th>Registered At</th>
                        <th>Role</th>
                        <th><span class="visually-hidden">Actions</span></th>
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
                        <td class="cell-nowrap">{{ formatDate(user.registeredAt) }}</td>
                        <td class="cell-role">
                            <UiBadge :tone="ROLE_TONES[user.role]">
                                {{ ROLE_LABELS[user.role] }}
                            </UiBadge>
                        </td>
                        <td>
                            <div class="cell-actions">
                                <UiButton
                                    v-if="mayChangeRole(user)"
                                    size="sm"
                                    class="role-btn"
                                    @click.stop="roleTarget = user"
                                >
                                    Change role
                                </UiButton>
                                <UiButton
                                    v-if="mayResetMfa(user)"
                                    size="sm"
                                    class="role-btn"
                                    data-testid="mfa-reset"
                                    @click.stop="mfaTarget = user"
                                >
                                    Reset 2FA
                                </UiButton>
                                <!-- What was done to this account, in the audit log. -->
                                <router-link
                                    v-if="canReadLog"
                                    class="audit-link"
                                    :to="{
                                        path: '/admin/audit-log',
                                        query: { targetUserId: user.id },
                                    }"
                                    @click.stop
                                >
                                    Log
                                </router-link>
                            </div>
                        </td>
                    </tr>
                    <tr v-if="users.length === 0">
                        <td colspan="6" class="empty-row">No users found</td>
                    </tr>
                </tbody>
            </table>

            <div v-if="hasMore" class="load-more-wrap">
                <UiButton
                    variant="primary"
                    class="load-more-btn"
                    :loading="loadingMore"
                    @click="loadUsers(false)"
                >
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
