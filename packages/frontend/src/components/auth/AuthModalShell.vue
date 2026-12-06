<script setup lang="ts">
import { ref, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import { useModalDialog } from '@/composables/useModalDialog'

// The frame of an auth modal: the dimmed overlay, the panel, the title and the close button. What
// is inside is the slot's; the forms' styles are in assets/auth-forms.css. feat-350 (Р6): the
// overlay is teleported to <body> (no page container is its ancestor) and useModalDialog locks
// the scroll of the document while it is shown.
const props = defineProps<{
    show: boolean
    title: string
}>()

const emit = defineEmits<{ close: [] }>()

const { t } = useI18n()

// Both auth modals stay mounted and are shown by a class: the dialog behaviour follows `show`.
const panel = ref<HTMLElement | null>(null)
const titleId = useId()
useModalDialog({
    panel,
    isOpen: () => props.show,
    close: () => {
        emit('close')
    },
})
</script>

<template>
    <Teleport to="body">
        <div class="modal-overlay" :class="{ show }">
            <div
                ref="panel"
                class="modal auth-modal"
                role="dialog"
                aria-modal="true"
                :aria-labelledby="titleId"
                tabindex="-1"
            >
                <div class="modal-header">
                    <h3 :id="titleId">{{ title }}</h3>
                    <button
                        class="close-modal"
                        type="button"
                        data-modal-close
                        @click="emit('close')"
                        :aria-label="t('auth.closeModal')"
                    >
                        ×
                    </button>
                </div>

                <div class="modal-content">
                    <slot />
                </div>
            </div>
        </div>
    </Teleport>
</template>

<style scoped>
/* feat-299 (story 60): the panel is a --surface-1 card; the title has no divider line under it,
   the space between them is enough. Not moved onto UiModal (feat-285): the e2e selectors and
   the always-mounted, class-shown dialogs stay as they are. */
.modal-overlay {
    position: fixed;
    inset: 0;
    background-color: rgba(0, 0, 0, 0.5);
    display: flex;
    justify-content: center;
    align-items: center;
    opacity: 0;
    visibility: hidden;
    transition:
        opacity var(--duration-base) var(--ease-standard),
        visibility var(--duration-base) var(--ease-standard);
    z-index: 1000;
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
    padding: var(--space-4);
    padding-top: calc(var(--space-4) + env(safe-area-inset-top, 0px));
    padding-bottom: calc(var(--space-4) + env(safe-area-inset-bottom, 0px));
    overflow-y: auto;
    /* Its own scroll (and the panel's) does not pass the wheel on to the page. */
    overscroll-behavior: contain;
}

.dark-theme .modal-overlay {
    background-color: rgba(0, 0, 0, 0.7);
}

.modal-overlay.show {
    opacity: 1;
    visibility: visible;
}

.modal-overlay.show .modal {
    transform: translateY(0);
    opacity: 1;
}

.modal {
    background-color: var(--surface-1);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-card);
    width: 100%;
    max-width: 27.5rem;
    max-height: calc(
        100dvh - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px) - 32px
    );
    box-shadow: var(--shadow-lg);
    transform: translateY(-20px);
    transition: transform var(--duration-base) var(--ease-standard);
    position: relative;
    display: flex;
    flex-direction: column;
    overflow: hidden;
}

.modal:focus {
    outline: none;
}

.modal-header {
    padding: var(--space-5) var(--space-6) var(--space-2);
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--space-3);
}

.modal-header h3 {
    margin: 0;
    color: var(--text-primary);
    font-size: var(--font-size-xl);
    font-weight: var(--font-weight-semibold);
    line-height: var(--line-height-tight);
}

.close-modal {
    background: transparent;
    border: none;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-secondary);
    padding: 0;
    line-height: 1;
    width: 2rem;
    height: 2rem;
    border-radius: var(--radius-full);
    font-size: 1.375rem;
    flex-shrink: 0;
    transition:
        background-color var(--duration-fast) var(--ease-standard),
        color var(--duration-fast) var(--ease-standard);
}

.close-modal:hover {
    color: var(--text-primary);
    background-color: var(--surface-2);
}

.close-modal:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
}

.modal-content {
    padding: var(--space-2) var(--space-6) var(--space-6);
    flex: 0 1 auto;
    display: flex;
    flex-direction: column;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
}

@media (max-width: 767.98px) {
    .modal {
        max-width: 100%;
    }

    .modal-header {
        padding: var(--space-4) var(--space-4) var(--space-2);
    }

    .modal-content {
        padding: var(--space-2) var(--space-4) var(--space-5);
    }
}
</style>
