<script setup lang="ts">
// feat-300 (story 61): what a list or a page shows when there is nothing in it yet — an icon, a
// heading under the page's `h1`, a line of explanation and the action that fills it.
withDefaults(
    defineProps<{
        title: string
        description?: string
        headingLevel?: 2 | 3
    }>(),
    { description: undefined, headingLevel: 2 },
)
</script>

<template>
    <div class="ui-empty-state">
        <span v-if="$slots.icon" class="ui-empty-state__icon" aria-hidden="true">
            <slot name="icon" />
        </span>
        <component :is="`h${headingLevel}`" class="ui-empty-state__title">{{ title }}</component>
        <p v-if="description" class="ui-empty-state__description">{{ description }}</p>
        <div v-if="$slots.actions" class="ui-empty-state__actions">
            <slot name="actions" />
        </div>
    </div>
</template>

<style scoped>
.ui-empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    max-width: 26rem;
    margin: 0 auto;
    padding: var(--space-8) var(--space-4);
    text-align: center;
}

.ui-empty-state__icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 3.5rem;
    height: 3.5rem;
    margin-bottom: var(--space-2);
    border-radius: 50%;
    background-color: var(--accent-light);
    color: var(--accent-text);
}

.ui-empty-state__title {
    margin: 0;
    color: var(--text-primary);
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
    line-height: var(--line-height-snug);
}

.ui-empty-state__description {
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--font-size-base);
    line-height: var(--line-height-base);
}

.ui-empty-state__actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--space-2);
    margin-top: var(--space-3);
}
</style>
