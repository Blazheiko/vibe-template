<script setup lang="ts">
// A confirmation of the app's own: window.confirm() blocks the page and cannot be
// styled or tested. Mounted while it is shown. Built on UiModal (role alertdialog,
// the focus starts on the safe action).
import { useId } from 'vue'
import UiButton from './UiButton.vue'
import UiModal from './UiModal.vue'

withDefaults(
    defineProps<{
        title: string
        text: string
        confirmLabel: string
        cancelLabel: string
        /** The look of the confirm button; `danger` is the look it always had. */
        variant?: 'primary' | 'danger'
        /** The action runs; both buttons, Escape and the backdrop wait for it. */
        busy?: boolean
        /** A failed action stays open and explains why it did not finish. */
        error?: string | null
    }>(),
    { variant: 'danger', busy: false, error: null },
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
        <p v-if="error !== null" class="confirm-error" role="alert">{{ error }}</p>
        <template #footer>
            <!-- On UiButton; the confirm button is the one that is loading. -->
            <UiButton
                data-modal-initial-focus
                data-testid="confirm-cancel"
                :disabled="busy"
                @click="emit('cancel')"
            >
                {{ cancelLabel }}
            </UiButton>
            <UiButton
                :variant="variant"
                data-testid="confirm-accept"
                :loading="busy"
                @click="emit('confirm')"
            >
                {{ confirmLabel }}
            </UiButton>
        </template>
    </UiModal>
</template>

<style scoped>
.confirm-text {
    margin: 0 0 16px;
    color: var(--text-secondary);
}

.confirm-error {
    margin: 0 0 16px;
    color: var(--danger-text);
}
</style>
