<script setup lang="ts">
// feat-285: the frame every modal of the app shares — the backdrop, the panel, the ARIA of a
// dialog and its keyboard (useModalDialog: focus trap, Escape, the stack of dialogs, the focus
// returned on close). Mounted while it is shown, like the dialogs it replaces. feat-350 (Р6): the
// overlay is teleported to <body>, so no container of the page (`.admin-content`) is its
// ancestor and a wheel over it reaches only the document, which useModalDialog locks; it is
// fixed and above the page (--z-modal).
import { ref, useId } from 'vue'
import { useModalDialog } from '@/composables/useModalDialog'

const props = withDefaults(
    defineProps<{
        /** The accessible name, shown in the header unless the `header` slot replaces it. */
        title: string
        role?: 'dialog' | 'alertdialog'
        size?: 'sm' | 'md' | 'lg'
        /** Escape and a click on the backdrop close it. */
        dismissible?: boolean
        /** An action runs: closing waits, assistive technology is told. */
        busy?: boolean
        /** `top`: above the other modals (the step-up dialog opens over one). */
        layer?: 'base' | 'top'
        /** The id of the element that describes the dialog (aria-describedby). */
        describedBy?: string
        testid?: string
    }>(),
    { role: 'dialog', size: 'md', dismissible: true, busy: false, layer: 'base' },
)
const emit = defineEmits<{ close: [] }>()

const panel = ref<HTMLElement | null>(null)
const titleId = useId()

function requestClose(): void {
    if (props.dismissible && !props.busy) emit('close')
}

useModalDialog({ panel, isOpen: () => true, close: requestClose })
</script>

<template>
    <Teleport to="body">
        <div
            class="ui-modal-overlay"
            :class="{ 'ui-modal-top': layer === 'top' }"
            @click.self="requestClose"
        >
            <div
                ref="panel"
                class="ui-modal-panel"
                :class="`ui-modal-${size}`"
                :role="role"
                aria-modal="true"
                :aria-labelledby="titleId"
                :aria-describedby="describedBy"
                :aria-busy="busy"
                :data-testid="testid"
                tabindex="-1"
            >
                <slot name="header" :title-id="titleId">
                    <h3 :id="titleId" class="ui-modal-title">{{ title }}</h3>
                </slot>
                <slot :title-id="titleId" />
                <div v-if="$slots.footer" class="ui-modal-footer">
                    <slot name="footer" />
                </div>
            </div>
        </div>
    </Teleport>
</template>

<style scoped>
.ui-modal-overlay {
    position: fixed;
    inset: 0;
    z-index: var(--z-modal, 2000);
    display: flex;
    justify-content: center;
    align-items: center;
    padding: 16px;
    background-color: rgba(0, 0, 0, 0.6);
}

.ui-modal-top {
    z-index: var(--z-modal-top, 2100);
}

.ui-modal-panel {
    width: 100%;
    max-height: 90vh;
    overflow-y: auto;
    /* The end of the panel's own scroll does not pass the wheel on to the page. */
    overscroll-behavior: contain;
    background: var(--bg-secondary);
    color: var(--text-primary);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-md, 12px);
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.2);
}

.ui-modal-panel:focus {
    outline: none;
}

.ui-modal-sm {
    max-width: 420px;
    padding: 20px;
}

.ui-modal-md {
    max-width: 520px;
}

.ui-modal-lg {
    max-width: 720px;
}

.ui-modal-title {
    margin: 0 0 8px;
}

.ui-modal-footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    flex-wrap: wrap;
}
</style>
