<script setup lang="ts">
// feat-298 (Р9, story 59): a short status label. The text is always --text-primary (the status
// colours are too light for text on every surface); the tone is a tinted background and a dot.
withDefaults(
    defineProps<{ tone?: 'neutral' | 'accent' | 'success' | 'warning' | 'danger' }>(),
    { tone: 'neutral' },
)
</script>

<template>
    <span class="ui-badge" :class="`ui-badge--${tone}`">
        <slot />
    </span>
</template>

<style scoped>
.ui-badge {
    --ui-badge-dot: var(--text-secondary);
    --ui-badge-bg: var(--surface-2);

    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    max-width: 100%;
    padding: 0.125rem var(--space-2);
    border-radius: var(--radius-badge);
    background-color: var(--ui-badge-bg);
    color: var(--text-primary);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-medium);
    line-height: var(--line-height-snug);
    white-space: nowrap;
}

.ui-badge:not(.ui-badge--neutral)::before {
    content: '';
    flex-shrink: 0;
    width: 0.375rem;
    height: 0.375rem;
    border-radius: 50%;
    background-color: var(--ui-badge-dot);
}

.ui-badge--accent {
    --ui-badge-dot: var(--accent-color);
    --ui-badge-bg: var(--accent-light);
}

.ui-badge--success {
    --ui-badge-dot: var(--success-color);
    --ui-badge-bg: var(--success-bg);
}

.ui-badge--warning {
    --ui-badge-dot: var(--warning-color);
    --ui-badge-bg: var(--warning-bg);
}

.ui-badge--danger {
    --ui-badge-dot: var(--danger-color);
    --ui-badge-bg: var(--danger-bg);
}
</style>
