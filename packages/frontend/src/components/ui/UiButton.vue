<script setup lang="ts">
// feat-286: the button of the app's forms. `type` is `button` unless asked otherwise, so a button
// inside a form never submits it by accident; `loading` disables it and says so. feat-291:
// `danger` for a destructive action; a visible keyboard focus; the disabled and loading looks.
withDefaults(
    defineProps<{
        variant?: 'primary' | 'secondary' | 'danger'
        type?: 'button' | 'submit'
        disabled?: boolean
        loading?: boolean
    }>(),
    { variant: 'secondary', type: 'button', disabled: false, loading: false },
)
</script>

<template>
    <button
        :type="type"
        class="ui-button"
        :class="`ui-button--${variant}`"
        :disabled="disabled || loading"
        :aria-busy="loading || undefined"
    >
        <slot />
    </button>
</template>

<style scoped>
.ui-button {
    min-height: 36px;
    border: 1px solid var(--border-color);
    border-radius: 6px;
    padding: 0 12px;
    cursor: pointer;
}

.ui-button--primary {
    background: var(--accent-color);
    color: var(--on-accent);
    border-color: var(--accent-color);
}

.ui-button--secondary {
    background: var(--bg-primary);
    color: var(--text-primary);
}

.ui-button--danger {
    background: var(--danger-color);
    color: #fff;
    border-color: var(--danger-color);
}

.ui-button:focus-visible {
    outline: 2px solid var(--accent-color);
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
