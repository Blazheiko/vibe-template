<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import AccountSection from './AccountSection.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiBadge from '@/components/ui/UiBadge.vue'
import type { SessionView } from 'shared'
import UiConfirmDialog from '@/components/ui/UiConfirmDialog.vue'
import { useActiveSessions } from '@/composables/useActiveSessions'
import { useDateFormat } from '@/composables/useDateFormat'
import { oauthProviderLabel } from '@/utils/oauth-provider-label'

// feat-233: the active sessions of the account (Р7–Р13). The section has the `#sessions` anchor
// the sign-in mail and push link to.

const { t } = useI18n()
const { formatDate, formatDateTime } = useDateFormat()
const sessions = useActiveSessions()

const HOUR_MS = 60 * 60_000

/** Accurate to the hour (Р4): "less than an hour ago", "N h ago", "yesterday", a date. */
const lastSeenLabel = (iso: string | null, now = Date.now()): string => {
    if (iso === null) return t('account.sessions.lastSeenUnknown')
    const elapsed = now - new Date(iso).getTime()
    let when: string
    if (!Number.isFinite(elapsed) || elapsed < HOUR_MS) {
        when = t('account.sessions.lastSeenLessThanHour')
    } else if (elapsed < 24 * HOUR_MS) {
        when = t('account.sessions.lastSeenHours', { n: Math.floor(elapsed / HOUR_MS) })
    } else if (elapsed < 48 * HOUR_MS) {
        when = t('account.sessions.lastSeenYesterday')
    } else {
        when = formatDate(iso)
    }
    return t('account.sessions.lastSeen', { when })
}

const deviceLabel = (session: SessionView): string => {
    const browser =
        session.browser === 'unknown' ? t('account.sessions.unknownBrowser') : session.browser
    const os = session.os === 'unknown' ? t('account.sessions.unknownOs') : session.os
    return `${browser} · ${os}`
}

const methodLabel = (session: SessionView): string => {
    if (session.method === 'oauth') {
        return oauthProviderLabel(session.provider ?? '')
    }
    if (session.method === 'passkey') return t('account.sessions.methodPasskey')
    return session.method === 'register'
        ? t('account.sessions.methodRegister')
        : t('account.sessions.methodPassword')
}

const ICONS: Record<SessionView['deviceType'], string> = {
    desktop: 'M4 5h16v10H4zM2 17h20v2H2z',
    mobile: 'M8 2h8a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zm3 17h2',
    tablet: 'M5 2h14a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zm6 17h2',
    unknown: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 12v.01M12 7v5',
}

type Pending = { kind: 'one'; session: SessionView } | { kind: 'others' }
const pending = ref<Pending | null>(null)

const confirmText = computed(() => {
    const value = pending.value
    if (value === null) return ''
    return value.kind === 'one'
        ? t('account.sessions.confirmEndText', { device: deviceLabel(value.session) })
        : t('account.sessions.confirmEndOthersText')
})

const confirm = async (): Promise<void> => {
    const value = pending.value
    pending.value = null
    if (value === null) return
    if (value.kind === 'one') await sessions.revoke(value.session.id)
    else await sessions.revokeOthers()
}

const noticeText = computed(() =>
    sessions.notice.value === null ? '' : t(`account.sessions.${sessions.notice.value}`),
)
const noticeIsError = computed(
    () => sessions.notice.value === 'errorEnd' || sessions.notice.value === 'tryAgain',
)

const all = computed(() =>
    sessions.current.value === null
        ? sessions.others.value
        : [sessions.current.value, ...sessions.others.value],
)
</script>

<template>
    <AccountSection
        id="sessions"
        :title="t('account.sessions.title')"
        :description="t('account.sessions.help')"
        data-testid="active-sessions"
        :busy="!sessions.loaded.value && sessions.error.value === null"
    >
        <p v-if="!sessions.loaded.value && sessions.loading.value" class="form-message">
            {{ t('account.sessions.loading') }}
        </p>
        <div
            v-if="sessions.error.value !== null"
            class="form-message status-warning"
            role="alert"
            data-testid="sessions-error"
        >
            {{
                sessions.error.value === 'unavailable'
                    ? t('account.sessions.errorUnavailable')
                    : t('account.sessions.errorLoad')
            }}
            <UiButton size="sm" @click="sessions.load()">
                {{ t('account.sessions.retry') }}
            </UiButton>
        </div>

        <ul v-if="sessions.loaded.value" class="session-list">
            <li
                v-for="session in all"
                :key="session.id"
                class="session-card"
                :data-testid="session.current ? 'session-current' : 'session-other'"
                :data-session-id="session.id"
            >
                <svg class="device-icon" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                        :d="ICONS[session.deviceType]"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.6"
                    />
                </svg>
                <div class="session-body">
                    <div class="session-title">
                        <strong>{{ deviceLabel(session) }}</strong>
                        <span class="visually-hidden">
                            {{ t(`account.sessions.deviceTypes.${session.deviceType}`) }}
                        </span>
                        <UiBadge v-if="session.current" tone="accent">
                            {{ t('account.sessions.thisDevice') }}
                        </UiBadge>
                        <UiBadge v-if="session.online" tone="success" data-testid="session-online">
                            {{ t('account.sessions.online') }}
                        </UiBadge>
                    </div>
                    <p class="session-meta">
                        <span>{{ t('account.sessions.ip', { ip: session.ip }) }}</span>
                        <span>{{ methodLabel(session) }}</span>
                    </p>
                    <p class="session-meta">
                        <span>
                            {{
                                t('account.sessions.signedIn', {
                                    date: formatDateTime(session.signedInAt),
                                })
                            }}
                        </span>
                        <span :title="t('account.sessions.lastSeenHint')">
                            {{ lastSeenLabel(session.lastSeenAt) }}
                        </span>
                    </p>
                    <p class="session-ua" :title="session.userAgent">{{ session.userAgent }}</p>
                </div>
                <UiButton
                    v-if="!session.current"
                    size="sm"
                    data-testid="session-end"
                    :disabled="sessions.ending.value.has(session.id)"
                    @click="pending = { kind: 'one', session }"
                >
                    {{ t('account.sessions.end') }}
                </UiButton>
            </li>
        </ul>

        <p
            v-if="
                sessions.loaded.value &&
                sessions.others.value.length === 0 &&
                !sessions.nextCursor.value
            "
            class="form-message"
            data-testid="sessions-empty"
        >
            {{ t('account.sessions.empty') }}
        </p>

        <div class="session-actions">
            <UiButton
                v-if="sessions.nextCursor.value"
                data-testid="sessions-more"
                :disabled="sessions.loadingMore.value"
                @click="sessions.loadMore()"
            >
                {{ t('account.sessions.showMore') }}
            </UiButton>
            <UiButton
                v-if="sessions.others.value.length > 0 || sessions.nextCursor.value"
                data-testid="sessions-end-others"
                :disabled="sessions.endingOthers.value"
                @click="pending = { kind: 'others' }"
            >
                {{ t('account.sessions.endOthers') }}
            </UiButton>
        </div>

        <p
            v-if="noticeText"
            class="form-message"
            :class="{ 'status-warning': noticeIsError }"
            role="status"
            data-testid="sessions-notice"
        >
            {{ noticeText }}
        </p>

        <UiConfirmDialog
            v-if="pending"
            :title="
                pending.kind === 'one'
                    ? t('account.sessions.confirmEndTitle')
                    : t('account.sessions.confirmEndOthersTitle')
            "
            :text="confirmText"
            :confirm-label="t('account.sessions.confirm')"
            :cancel-label="t('account.sessions.cancel')"
            @confirm="confirm"
            @cancel="pending = null"
        />
    </AccountSection>
</template>

<style scoped>
.form-message {
    margin: 0 0 var(--space-3);
    color: var(--text-secondary);
    font-size: var(--font-size-sm);
}

.form-message:last-child {
    margin-bottom: 0;
}

.status-warning {
    color: var(--warning-text);
}

.session-list {
    list-style: none;
    margin: 0 0 var(--space-4);
    padding: 0;
    display: grid;
    /* feat-335: an implicit auto column grows to the min-content of a card, which is the whole
       nowrap user agent; one shrinkable column keeps the cards inside and cuts it with ellipsis. */
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-2);
}

.session-card {
    display: flex;
    gap: var(--space-3);
    align-items: flex-start;
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-control);
    padding: var(--space-3);
    background: var(--surface-0);
}

.device-icon {
    width: 1.75rem;
    height: 1.75rem;
    flex: none;
    color: var(--text-secondary);
}

.session-body {
    flex: 1;
    min-width: 0;
}

.session-title {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
}

.session-meta {
    margin: var(--space-1) 0 0;
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-3);
    color: var(--text-secondary);
    font-size: var(--font-size-sm);
}

.session-ua {
    margin: var(--space-1) 0 0;
    font-size: var(--font-size-xs);
    color: var(--text-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.session-actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
}
</style>
