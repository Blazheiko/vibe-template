<script setup lang="ts">
// The Dashboard — where a sign-in ends and the logo and the menu lead. The first
// version shows only what the client already has (no requests of its own): the greeting, the
// cards that lead to the sections (a module adds its own: dashboard-cards.ts), the unread count, the admin pages of a staff role and the
// reminder to confirm the email. The security card (sessions, MFA, passkeys) is the exception:
// it reads the account API itself and is not shown in a recovery session.
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { isStaffRole } from 'shared/access'
import DashboardSecurityCard from '@/components/dashboard/DashboardSecurityCard.vue'
import { MODULE_DASHBOARD_CARDS } from '@/components/dashboard/dashboard-cards'
import UiCard from '@/components/ui/UiCard.vue'
import UiIcon from '@/components/ui/UiIcon.vue'
import UiPageHeader from '@/components/ui/UiPageHeader.vue'
import { useNotificationsStore } from '@/stores/notifications'
import { useUserStore } from '@/stores/user'
import { buildAvatarUrl } from '@/utils/avatar-url'
import { adminPagesFor } from '@/views/admin/admin-pages'

defineOptions({ name: 'DashboardView' })

const { t } = useI18n()
const userStore = useUserStore()
const notifications = useNotificationsStore()

const user = computed(() => userStore.user)
const displayName = computed(() => user.value?.name || user.value?.email || user.value?.phone || '')
const initial = computed(() => displayName.value.trim().charAt(0).toUpperCase() || '?')
const avatarUrl = computed(() => buildAvatarUrl(user.value?.avatar))

const unread = computed(() => notifications.unreadCount)
const adminPages = computed(() =>
    isStaffRole(user.value?.role) ? adminPagesFor(user.value?.role) : [],
)
const recovery = computed(() => userStore.recovery !== null)
const emailToConfirm = computed(() =>
    user.value?.email && !user.value.emailVerified ? user.value.email : null,
)
</script>

<template>
    <div class="dashboard" data-testid="dashboard">
        <UiPageHeader :title="t('dashboard.title')">
            <template #leading>
                <span class="dashboard__avatar" data-testid="dashboard-avatar">
                    <img v-if="avatarUrl" :src="avatarUrl" alt="" width="56" height="56" />
                    <template v-else>{{ initial }}</template>
                </span>
            </template>
            <template #subtitle>{{ t('dashboard.greeting', { name: displayName }) }}</template>
        </UiPageHeader>

        <div
            v-if="emailToConfirm !== null"
            class="dashboard__reminder"
            role="status"
            data-testid="dashboard-email-reminder"
        >
            <UiIcon name="mail" :size="20" class="dashboard__reminder-icon" />
            <p>
                {{ t('dashboard.emailReminder', { email: emailToConfirm }) }}
                <RouterLink to="/account">{{ t('dashboard.emailReminderAction') }}</RouterLink>
            </p>
        </div>

        <div class="dashboard__grid">
            <UiCard interactive data-testid="dashboard-card-account">
                <template #icon><UiIcon name="user" :size="22" /></template>
                <template #title>
                    <RouterLink to="/account" class="ui-card__link">
                        {{ t('dashboard.account.title') }}
                    </RouterLink>
                </template>
                <template #aside>
                    <UiIcon name="chevron-right" :size="18" class="dashboard__chevron" />
                </template>
                {{ t('dashboard.account.text') }}
            </UiCard>

            <DashboardSecurityCard v-if="!recovery" />

            <UiCard interactive data-testid="dashboard-card-notifications">
                <template #icon><UiIcon name="bell" :size="22" /></template>
                <template #title>
                    <RouterLink to="/notifications" class="ui-card__link">
                        {{ t('dashboard.notifications.title') }}
                    </RouterLink>
                </template>
                <template #aside>
                    <span v-if="unread > 0" class="dashboard__count" data-testid="dashboard-unread">
                        {{ t('dashboard.notifications.unread', { count: notifications.badge }) }}
                    </span>
                    <UiIcon v-else name="chevron-right" :size="18" class="dashboard__chevron" />
                </template>
                {{ t('dashboard.notifications.text') }}
            </UiCard>

            <UiCard
                v-for="card in MODULE_DASHBOARD_CARDS"
                :key="card.id"
                interactive
                :data-testid="`dashboard-card-${card.id}`"
            >
                <template #icon><UiIcon :name="card.icon" :size="22" /></template>
                <template #title>
                    <RouterLink :to="card.to" class="ui-card__link">
                        {{ t(card.title) }}
                    </RouterLink>
                </template>
                <template #aside>
                    <UiIcon name="chevron-right" :size="18" class="dashboard__chevron" />
                </template>
                {{ t(card.text) }}
            </UiCard>

            <UiCard
                v-if="adminPages.length > 0"
                :title="t('dashboard.admin.title')"
                data-testid="dashboard-card-admin"
            >
                <template #icon><UiIcon name="shield" :size="22" /></template>
                <ul class="dashboard__admin-pages">
                    <li v-for="page in adminPages" :key="page.path">
                        <RouterLink :to="page.path" class="dashboard__admin-link">
                            {{ t(page.labelKey) }}
                            <UiIcon name="chevron-right" :size="16" />
                        </RouterLink>
                    </li>
                </ul>
            </UiCard>
        </div>
    </div>
</template>

<style scoped>
.dashboard {
    box-sizing: border-box;
    width: 100%;
    max-width: 1200px;
    margin: 0 auto;
    padding: var(--space-8) var(--space-6) var(--space-12);
}

.dashboard__avatar {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 3.5rem;
    height: 3.5rem;
    overflow: hidden;
    border-radius: 50%;
    background-color: var(--accent-color);
    color: var(--on-accent);
    font-size: var(--font-size-xl);
    font-weight: 600;
}

.dashboard__avatar img {
    width: 100%;
    height: 100%;
    object-fit: cover;
}

.dashboard__reminder {
    display: flex;
    align-items: flex-start;
    gap: var(--space-3);
    margin-bottom: var(--space-6);
    padding: var(--space-3) var(--space-4);
    border: 1px solid var(--border-subtle);
    border-left: 4px solid var(--warning-color);
    border-radius: var(--radius-control);
    background-color: var(--surface-1);
    color: var(--text-primary);
}

.dashboard__reminder p {
    margin: 0;
    line-height: var(--line-height-base);
    overflow-wrap: anywhere;
}

.dashboard__reminder a {
    color: var(--accent-text);
    font-weight: var(--font-weight-semibold);
}

.dashboard__reminder a:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
}

.dashboard__reminder-icon {
    flex-shrink: 0;
    margin-top: 2px;
    color: var(--warning-color);
}

/* One column on a phone, two from 768px, three from 1280px. */
.dashboard__grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-4);
}

@media (min-width: 768px) {
    .dashboard__grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }
}

@media (min-width: 1280px) {
    .dashboard__grid {
        grid-template-columns: repeat(3, minmax(0, 1fr));
    }
}

.dashboard__chevron {
    flex-shrink: 0;
    color: var(--text-secondary);
}

.dashboard__count {
    flex-shrink: 0;
    padding: 0.125rem var(--space-3);
    border-radius: var(--radius-full);
    background-color: var(--accent-color);
    color: var(--on-accent);
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
    white-space: nowrap;
}

.dashboard__admin-pages {
    margin: 0;
    padding: 0;
    list-style: none;
}

.dashboard__admin-link {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    min-height: 2.5rem;
    padding: 0 var(--space-2);
    margin: 0 calc(-1 * var(--space-2));
    border-radius: var(--radius-badge);
    color: var(--text-primary);
    text-decoration: none;
}

.dashboard__admin-link:hover {
    background-color: var(--surface-2);
}

.dashboard__admin-link:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
}

@media (max-width: 767.98px) {
    .dashboard {
        padding: var(--space-5) var(--space-4) var(--space-8);
    }
}
</style>
