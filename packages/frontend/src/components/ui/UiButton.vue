<script setup lang="ts">
// feat-286: the button of the app's forms. `type` is `button` unless asked otherwise, so a button
// inside a form never submits it by accident; `loading` disables it and says so.
withDefaults(
    defineProps<{
        variant?: 'primary' | 'secondary'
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
    color: #fff;
    border-color: var(--accent-color);
}

.ui-button--secondary {
    background: var(--bg-primary);
    color: var(--text-primary);
}
</style>
