<script setup lang="ts">
// A confirmation of the app's own (feat-233): window.confirm() blocks the page and cannot be
// styled or tested. Mounted while it is shown. feat-285: built on UiModal (role alertdialog,
// the focus starts on the safe action).
import { useId } from 'vue'
import UiModal from './UiModal.vue'

withDefaults(
    defineProps<{
        title: string
        text: string
        confirmLabel: string
        cancelLabel: string
        /** feat-283: the look of the confirm button; `danger` is the look it always had. */
        variant?: 'primary' | 'danger'
        /** feat-283: the action runs; both buttons, Escape and the backdrop wait for it. */
        busy?: boolean
    }>(),
    { variant: 'danger', busy: false },
)
const emit = defineEmits<{ confirm: []; cancel: [] }>()
const textId = useId()
</script>

<template>
    <UiModal
        :title="title"
        role="alertdialog"
        size="sm"
        :busy="busy"
        :described-by="textId"
        testid="confirm-dialog"
        @close="emit('cancel')"
    >
        <p :id="textId" class="confirm-text">{{ text }}</p>
        <template #footer>
            <button
                class="secondary-button"
                type="button"
                data-modal-initial-focus
                data-testid="confirm-cancel"
                :disabled="busy"
                @click="emit('cancel')"
            >
                {{ cancelLabel }}
            </button>
            <button
                :class="variant === 'danger' ? 'danger-button' : 'primary-button'"
                type="button"
                data-testid="confirm-accept"
                :disabled="busy"
                @click="emit('confirm')"
            >
                {{ confirmLabel }}
            </button>
        </template>
    </UiModal>
</template>

<style scoped>
.confirm-text {
    margin: 0 0 16px;
    color: var(--text-secondary);
}

.secondary-button,
.danger-button,
.primary-button {
    min-height: 36px;
    border: 1px solid var(--border-color);
    border-radius: 6px;
    padding: 0 12px;
    cursor: pointer;
}

.secondary-button {
    background: var(--bg-primary);
    color: var(--text-primary);
}

.primary-button {
    background: var(--accent-color);
    border-color: var(--accent-color);
    color: #fff;
}

.danger-button {
    background: var(--error-color, #b91c1c);
    border-color: var(--error-color, #b91c1c);
    color: #fff;
}

.secondary-button:disabled,
.danger-button:disabled,
.primary-button:disabled {
    opacity: 0.6;
    cursor: wait;
}
</style>
