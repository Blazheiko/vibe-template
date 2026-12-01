<script setup lang="ts">
// feat-286: the button of the app's forms. `type` is `button` unless asked otherwise, so a button
// inside a form never submits it by accident; `loading` disables it and says so. feat-291:
// `danger` for a destructive action; a visible keyboard focus; the disabled and loading looks.
// feat-297 (Р9): sizes `sm`/`md`/`lg` (in `rem`, so they follow the font size) and `ghost`, a
// quiet action without a frame; the look comes from the tokens of styles.css.
withDefaults(
    defineProps<{
        variant?: 'primary' | 'secondary' | 'danger' | 'ghost'
        size?: 'sm' | 'md' | 'lg'
        type?: 'button' | 'submit'
        disabled?: boolean
        loading?: boolean
    }>(),
    { variant: 'secondary', size: 'md', type: 'button', disabled: false, loading: false },
)
</script>

<template>
    <button
        :type="type"
        class="ui-button"
        :class="[`ui-button--${variant}`, `ui-button--${size}`]"
        :disabled="disabled || loading"
        :aria-busy="loading || undefined"
    >
        <slot />
    </button>
</template>

<style scoped>
.ui-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-control);
    font-weight: var(--font-weight-medium);
    line-height: var(--line-height-tight);
    cursor: pointer;
    transition:
        background-color var(--duration-fast) var(--ease-standard),
        border-color var(--duration-fast) var(--ease-standard);
}

.ui-button--sm {
    min-height: 2rem;
    padding: 0 var(--space-3);
    font-size: var(--font-size-sm);
}

.ui-button--md {
    min-height: 2.25rem;
    padding: 0 var(--space-4);
    font-size: var(--font-size-base);
}

.ui-button--lg {
    min-height: 2.75rem;
    padding: 0 var(--space-5);
    font-size: var(--font-size-md);
}

.ui-button--primary {
    background: var(--accent-color);
    color: var(--on-accent);
    border-color: var(--accent-color);
}

.ui-button--primary:hover:not(:disabled) {
    background: var(--accent-hover);
    border-color: var(--accent-hover);
}

.ui-button--secondary {
    background: var(--surface-0);
    color: var(--text-primary);
}

.ui-button--secondary:hover:not(:disabled) {
    background: var(--surface-2);
}

.ui-button--danger {
    background: var(--danger-color);
    color: #fff;
    border-color: var(--danger-color);
}

/* feat-306: the danger button answers the pointer as the primary one does. */
.ui-button--danger:hover:not(:disabled) {
    background: var(--danger-hover);
    border-color: var(--danger-hover);
}

.ui-button--ghost {
    background: transparent;
    color: var(--accent-text);
    border-color: transparent;
}

.ui-button--ghost:hover:not(:disabled) {
    background: var(--accent-light);
}

.ui-button:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
}

.ui-button:disabled {
    opacity: 0.6;
    cursor: not-allowed;
}

.ui-button[aria-busy='true'] {
    cursor: wait;
}
</style>
