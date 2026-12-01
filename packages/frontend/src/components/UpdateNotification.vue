<script setup lang="ts">
import { useI18n } from 'vue-i18n'

import UiButton from '@/components/ui/UiButton.vue'

const { t } = useI18n()
const emit = defineEmits<(e: 'refresh' | 'dismiss') => void>()
</script>

<template>
    <div class="update-notification">
        <div class="content">
            <div class="title">🚀 {{ t('update.title') }}</div>
            <div class="message">{{ t('update.subtitle') }}</div>
        </div>
        <div class="actions">
            <UiButton size="sm" @click="emit('dismiss')">{{ t('update.later') }}</UiButton>
            <UiButton variant="primary" size="sm" @click="emit('refresh')">{{
                t('update.refresh')
            }}</UiButton>
        </div>
    </div>
</template>

<style scoped>
.update-notification {
    position: fixed;
    top: 20px;
    right: 20px;
    background: var(--glass-bg);
    color: var(--text-color);
    padding: 16px 20px;
    border: 1px solid var(--glass-border);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-lg);
    z-index: 10000;
    max-width: 320px;
    animation: slideIn 0.3s cubic-bezier(0.16, 1, 0.3, 1);
    display: flex;
    flex-direction: column;
    gap: 12px;
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
}

.title {
    font-weight: 600;
    font-size: 0.9375rem;
}

.message {
    opacity: 0.8;
    font-size: var(--font-size-sm);
    margin-top: 4px;
}

.actions {
    display: flex;
    gap: 8px;
    justify-content: flex-end;
}

/* A phone: full-width buttons with a finger-sized target (UiButton is the root of each, so the
   scoped rule reaches it). */
@media (max-width: 767.98px) {
    .actions {
        flex-direction: column;
    }

    .actions > button {
        width: 100%;
        min-height: 2.75rem;
        font-size: var(--font-size-md);
    }
}

@keyframes slideIn {
    from {
        transform: translateX(120%);
        opacity: 0;
    }
    to {
        transform: translateX(0);
        opacity: 1;
    }
}
</style>
