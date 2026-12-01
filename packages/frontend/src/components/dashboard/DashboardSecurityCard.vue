<script setup lang="ts">
// feat-303 (Р13): the security card of the dashboard — how many sessions are active, whether the
// authenticator app is on and how many passkeys there are. Three requests of the existing account
// API (GET /account/sessions, GET /account/mfa, GET /account/passkeys), each with its own
// skeleton, error and retry: a failure stays inside its part of the card and never breaks the page
// (feat-309: the passkeys no longer ride on the MFA status, so its failure does not hide them). The card reads, it does not listen to the socket or open one. The dashboard
// hides it in a recovery session (the guard sends such a session to the account page anyway).
import { computed, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { useI18n } from 'vue-i18n'
import UiBadge from '@/components/ui/UiBadge.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiCard from '@/components/ui/UiCard.vue'
import UiEmptyState from '@/components/ui/UiEmptyState.vue'
import UiIcon from '@/components/ui/UiIcon.vue'
import UiSkeleton from '@/components/ui/UiSkeleton.vue'
import { accountApi, mfaApi, passkeyApi } from '@/utils/api'

defineOptions({ name: 'DashboardSecurityCard' })

const SESSIONS_LINK = '/account#sessions'
const SECURITY_LINK = '/account#security'

type Part<T> = { state: 'loading' } | { state: 'error' } | { state: 'ready'; value: T }

const { t } = useI18n()

/** The sessions of the first page; `more` when the list goes on past it. */
const sessions = ref<Part<{ count: number; more: boolean }>>({ state: 'loading' })
/** Whether the authenticator app is on. */
const totp = ref<Part<boolean>>({ state: 'loading' })
/** How many passkeys the account has. */
const passkeys = ref<Part<number>>({ state: 'loading' })
/** feat-306: one status for the card; one per part read the same text twice. */
const loading = computed(() =>
    [sessions.value, totp.value, passkeys.value].some((part) => part.state === 'loading'),
)
/** No second factor at all: known only when both parts are read. */
const noFactor = computed(
    () =>
        totp.value.state === 'ready' &&
        !totp.value.value &&
        passkeys.value.state === 'ready' &&
        passkeys.value.value === 0,
)

async function loadSessions(): Promise<void> {
    sessions.value = { state: 'loading' }
    try {
        const { data, error } = await accountApi.listSessions()
        if (error !== null || data?.status !== 'success') {
            sessions.value = { state: 'error' }
            return
        }
        const count = (data.current === null ? 0 : 1) + data.others.length
        sessions.value = { state: 'ready', value: { count, more: data.nextCursor !== null } }
    } catch {
        sessions.value = { state: 'error' }
    }
}

async function loadTotp(): Promise<void> {
    totp.value = { state: 'loading' }
    try {
        const { data, error } = await mfaApi.status()
        if (error !== null || data?.status !== 'success') {
            totp.value = { state: 'error' }
            return
        }
        totp.value = { state: 'ready', value: data.totp.enabled }
    } catch {
        totp.value = { state: 'error' }
    }
}

async function loadPasskeys(): Promise<void> {
    passkeys.value = { state: 'loading' }
    try {
        const { data, error } = await passkeyApi.list()
        if (error !== null || data?.status !== 'success') {
            passkeys.value = { state: 'error' }
            return
        }
        passkeys.value = { state: 'ready', value: data.passkeys.length }
    } catch {
        passkeys.value = { state: 'error' }
    }
}

onMounted(() => {
    void loadSessions()
    void loadTotp()
    void loadPasskeys()
})
</script>

<template>
    <UiCard :title="t('dashboard.security.title')" data-testid="dashboard-card-security">
        <template #icon><UiIcon name="shield" :size="22" /></template>

        <div class="security-card">
            <!-- feat-306: the live region stays; only its text changes (one added together with
                 its text is often not announced). -->
            <span class="visually-hidden" role="status">{{
                loading ? t('dashboard.security.loading') : ''
            }}</span>
            <div
                v-if="sessions.state === 'loading'"
                class="security-card__loading"
                aria-busy="true"
            >
                <UiSkeleton width="60%" />
            </div>
            <div
                v-else-if="sessions.state === 'error'"
                class="security-card__error"
                role="alert"
                data-testid="dashboard-security-sessions-error"
            >
                <p>{{ t('dashboard.security.sessionsError') }}</p>
                <UiButton size="sm" variant="ghost" @click="loadSessions">
                    {{ t('dashboard.security.retry') }}
                </UiButton>
            </div>
            <RouterLink
                v-else
                :to="SESSIONS_LINK"
                class="security-card__row"
                data-testid="dashboard-security-sessions"
            >
                <span>{{ t('dashboard.security.sessions') }}</span>
                <span class="security-card__value">
                    <!-- "N+": the list goes on past the first page. -->
                    {{ sessions.value.count }}{{ sessions.value.more ? '+' : '' }}
                    <UiIcon name="chevron-right" :size="16" class="security-card__chevron" />
                </span>
            </RouterLink>

            <UiEmptyState
                v-if="noFactor"
                class="security-card__empty"
                :heading-level="3"
                :title="t('dashboard.security.emptyTitle')"
                :description="t('dashboard.security.emptyText')"
                data-testid="dashboard-security-empty"
            >
                <template #actions>
                    <RouterLink :to="SECURITY_LINK" class="security-card__action">
                        {{ t('dashboard.security.emptyAction') }}
                    </RouterLink>
                </template>
            </UiEmptyState>
            <template v-else>
                <div
                    v-if="totp.state === 'loading'"
                    class="security-card__loading"
                    aria-busy="true"
                >
                    <UiSkeleton width="70%" />
                </div>
                <div
                    v-else-if="totp.state === 'error'"
                    class="security-card__error"
                    role="alert"
                    data-testid="dashboard-security-mfa-error"
                >
                    <p>{{ t('dashboard.security.mfaError') }}</p>
                    <UiButton size="sm" variant="ghost" @click="loadTotp">
                        {{ t('dashboard.security.retry') }}
                    </UiButton>
                </div>
                <RouterLink
                    v-else
                    :to="SECURITY_LINK"
                    class="security-card__row"
                    data-testid="dashboard-security-totp"
                >
                    <span>{{ t('dashboard.security.totp') }}</span>
                    <span class="security-card__value">
                        <UiBadge :tone="totp.value ? 'success' : 'neutral'">
                            {{
                                totp.value
                                    ? t('dashboard.security.on')
                                    : t('dashboard.security.off')
                            }}
                        </UiBadge>
                        <UiIcon name="chevron-right" :size="16" class="security-card__chevron" />
                    </span>
                </RouterLink>

                <div
                    v-if="passkeys.state === 'loading'"
                    class="security-card__loading"
                    aria-busy="true"
                >
                    <UiSkeleton width="50%" />
                </div>
                <div
                    v-else-if="passkeys.state === 'error'"
                    class="security-card__error"
                    role="alert"
                    data-testid="dashboard-security-passkeys-error"
                >
                    <p>{{ t('dashboard.security.passkeysError') }}</p>
                    <UiButton size="sm" variant="ghost" @click="loadPasskeys">
                        {{ t('dashboard.security.retry') }}
                    </UiButton>
                </div>
                <RouterLink
                    v-else
                    :to="SECURITY_LINK"
                    class="security-card__row"
                    data-testid="dashboard-security-passkeys"
                >
                    <span>{{ t('dashboard.security.passkeys') }}</span>
                    <span class="security-card__value">
                        <template v-if="passkeys.value > 0">{{ passkeys.value }}</template>
                        <UiBadge v-else>{{ t('dashboard.security.none') }}</UiBadge>
                        <UiIcon name="chevron-right" :size="16" class="security-card__chevron" />
                    </span>
                </RouterLink>
            </template>
        </div>
    </UiCard>
</template>

<style scoped>
.security-card {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
}

.security-card__row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-height: 2.5rem;
    padding: 0 var(--space-2);
    margin: 0 calc(-1 * var(--space-2));
    border-radius: var(--radius-badge);
    color: var(--text-primary);
    text-decoration: none;
}

.security-card__row:hover {
    background-color: var(--surface-2);
}

.security-card__row:focus-visible,
.security-card__action:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
}

.security-card__value {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: var(--space-2);
    font-weight: var(--font-weight-semibold);
}

.security-card__chevron {
    color: var(--text-secondary);
}

.security-card__loading {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: var(--space-3);
    min-height: 2.5rem;
    padding: var(--space-2) 0;
}

.security-card__error {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    min-height: 2.5rem;
    color: var(--text-primary);
}

.security-card__error p {
    margin: 0;
}

.security-card .security-card__empty {
    padding: var(--space-3) 0 0;
}

.security-card__action {
    color: var(--accent-text);
    font-weight: var(--font-weight-semibold);
}
</style>
