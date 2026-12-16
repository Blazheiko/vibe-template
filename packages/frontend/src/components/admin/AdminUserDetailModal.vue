<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { useDateFormat } from '@/composables/useDateFormat'
import type { AdminOnlineUserDetail } from 'shared/responses'
import UiModal from '@/components/ui/UiModal.vue'

defineProps<{
    open: boolean
    loading: boolean
    error: string | null
    user: AdminOnlineUserDetail | null
}>()

const emit = defineEmits<(e: 'close') => void>()

const { t } = useI18n()

function closeModal() {
    emit('close')
}

// In the time zone of the profile, or of the browser.
const { formatDateTime: formatDate } = useDateFormat()

function formatAppType(appType: 'web' | 'pwa' | null): string {
    if (appType === null) return '—'
    return appType.toUpperCase()
}
</script>

<template>
    <!-- The frame and keyboard are UiModal's; the title stays in the content. -->
    <UiModal v-if="open" :title="t('admin.userDetail.title')" size="lg" @close="closeModal">
        <template #header />
        <template #default="{ titleId }">
            <div class="online-modal__header">
                <div>
                    <h2 :id="titleId" class="online-modal__title">
                        {{ t('admin.userDetail.title') }}
                    </h2>
                    <div v-if="user !== null" class="online-modal__status">
                        <span
                            :class="[
                                'status-badge',
                                user.isOnline ? 'status-badge--online' : 'status-badge--offline',
                            ]"
                        >
                            {{
                                user.isOnline
                                    ? t('admin.userDetail.online')
                                    : t('admin.userDetail.offline')
                            }}
                        </span>
                    </div>
                </div>
                <button
                    class="online-modal__close"
                    type="button"
                    :aria-label="t('admin.userDetail.close')"
                    data-modal-close
                    @click="closeModal"
                >
                    ✕
                </button>
            </div>

            <div class="online-modal__body">
                <div v-if="loading" class="online-modal__loading">
                    {{ t('admin.userDetail.loading') }}
                </div>
                <div v-else-if="error !== null" class="online-modal__error">{{ error }}</div>
                <div v-else-if="user !== null" class="detail-grid">
                    <div class="detail-row">
                        <span>{{ t('admin.userDetail.id') }}</span
                        ><strong>{{ user.id }}</strong>
                    </div>
                    <div class="detail-row">
                        <span>{{ t('admin.userDetail.name') }}</span
                        ><strong>{{ user.name }}</strong>
                    </div>
                    <div class="detail-row">
                        <span>{{ t('admin.userDetail.email') }}</span
                        ><strong>{{ user.email }}</strong>
                    </div>
                    <div class="detail-row">
                        <span>{{ t('admin.userDetail.phone') }}</span
                        ><strong>{{ user.phone ?? '—' }}</strong>
                    </div>
                    <div class="detail-row">
                        <span>{{ t('admin.userDetail.role') }}</span
                        ><strong>{{ user.role }}</strong>
                    </div>
                    <div class="detail-row">
                        <span>{{ t('admin.userDetail.registeredAt') }}</span
                        ><strong>{{ formatDate(user.createdAt) }}</strong>
                    </div>
                    <div class="detail-row">
                        <span>{{ t('admin.userDetail.appType') }}</span
                        ><strong>{{ formatAppType(user.appType) }}</strong>
                    </div>
                    <div class="detail-row detail-row--wide">
                        <span>{{ t('admin.userDetail.userAgent') }}</span
                        ><strong>{{ user.userAgent ?? '—' }}</strong>
                    </div>
                    <div class="detail-row detail-row--wide">
                        <span>{{ t('admin.userDetail.activeConnections') }}</span>
                        <div v-if="user.connections.length > 0" class="connections-list">
                            <div
                                v-for="connection in user.connections"
                                :key="connection.uuid"
                                class="connection-card"
                            >
                                <div class="connection-card__row">
                                    <span>{{ t('admin.userDetail.ip') }}</span>
                                    <strong>{{ connection.ip }}</strong>
                                </div>
                                <div class="connection-card__row">
                                    <span>{{ t('admin.userDetail.userAgent') }}</span>
                                    <strong>{{ connection.userAgent }}</strong>
                                </div>
                                <div class="connection-card__row">
                                    <span>{{ t('admin.userDetail.appType') }}</span>
                                    <strong>{{ formatAppType(connection.appType) }}</strong>
                                </div>
                            </div>
                        </div>
                        <strong v-else>—</strong>
                    </div>
                </div>
            </div>
        </template>
    </UiModal>
</template>

<style scoped>
.online-modal__header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    padding: 18px 20px;
    border-bottom: 1px solid var(--border-color);
}

.online-modal__title {
    margin: 0;
    font-size: 1rem;
    font-weight: 600;
}

.online-modal__status {
    margin-top: 8px;
}

.online-modal__close {
    border: 1px solid var(--border-color);
    background: var(--bg-secondary);
    color: var(--text-primary);
    border-radius: 8px;
    padding: 6px 10px;
    cursor: pointer;
}

.online-modal__body {
    padding: 20px;
}

.online-modal__loading,
.online-modal__error {
    color: var(--text-secondary);
    font-size: 0.875rem;
}

.detail-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px 18px;
}

.detail-row {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 12px 14px;
    border: 1px solid var(--border-color);
    border-radius: 10px;
    background: var(--bg-secondary);
}

.detail-row span {
    color: var(--text-secondary);
    font-size: 0.75rem;
    text-transform: uppercase;
    letter-spacing: 0.04em;
}

.detail-row strong {
    font-size: 0.875rem;
    line-height: 1.4;
    word-break: break-word;
}

.detail-row--wide {
    grid-column: 1 / -1;
}

.connections-list {
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.connection-card {
    border: 1px solid var(--border-color);
    border-radius: 10px;
    background: var(--bg-primary);
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.connection-card__row {
    display: flex;
    flex-direction: column;
    gap: 4px;
}

.connection-card__row span {
    color: var(--text-secondary);
    font-size: 0.75rem;
    text-transform: uppercase;
    letter-spacing: 0.04em;
}

.connection-card__row strong {
    font-size: 0.8125rem;
    line-height: 1.4;
    word-break: break-word;
}

.status-badge {
    display: inline-flex;
    align-items: center;
    padding: 3px 8px;
    border-radius: 999px;
    font-size: 0.75rem;
    font-weight: 600;
}

.status-badge--online {
    background: color-mix(in srgb, var(--success, #2e7d52) 12%, transparent);
    color: var(--success, #2e7d52);
}

.status-badge--offline {
    background: color-mix(in srgb, var(--text-secondary) 15%, transparent);
    color: var(--text-secondary);
}

@media (max-width: 900px) {
    .detail-grid {
        grid-template-columns: 1fr;
    }
}
</style>
