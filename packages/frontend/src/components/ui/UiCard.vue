<script setup lang="ts">
// feat-296 (Р5): a card — a surface with a thin border, an optional icon and title, the content
// and a footer. `interactive` is for a card that is one link: put a link with the class
// `ui-card__link` in the title slot and its click area covers the whole card.
withDefaults(
    defineProps<{
        title?: string
        /** The level of the title's heading, under the page's `h1`. */
        headingLevel?: 2 | 3
        interactive?: boolean
    }>(),
    { title: undefined, headingLevel: 2, interactive: false },
)
</script>

<template>
    <section class="ui-card" :class="{ 'ui-card--interactive': interactive }">
        <div v-if="$slots.icon || title || $slots.title" class="ui-card__head">
            <span v-if="$slots.icon" class="ui-card__icon" aria-hidden="true">
                <slot name="icon" />
            </span>
            <component :is="`h${headingLevel}`" class="ui-card__title">
                <slot name="title">{{ title }}</slot>
            </component>
            <slot name="aside" />
        </div>
        <div v-if="$slots.default" class="ui-card__body">
            <slot />
        </div>
        <div v-if="$slots.footer" class="ui-card__footer">
            <slot name="footer" />
        </div>
    </section>
</template>

<style scoped>
.ui-card {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
    padding: 20px;
    background-color: var(--surface-1);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-xs);
    color: var(--text-primary);
}

.ui-card--interactive {
    transition:
        border-color 0.15s ease,
        box-shadow 0.15s ease,
        transform 0.15s ease;
}

.ui-card--interactive:hover {
    border-color: var(--accent-medium);
    box-shadow: var(--shadow-md);
    transform: translateY(-1px);
}

.ui-card--interactive:focus-within {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
}

.ui-card__head {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
}

.ui-card__icon {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    border-radius: var(--radius-md);
    background-color: var(--accent-light);
    color: var(--accent-text);
}

.ui-card__title {
    flex: 1;
    min-width: 0;
    margin: 0;
    font-size: 1.0625rem;
    font-weight: 600;
    line-height: 1.3;
    color: var(--text-primary);
}

/* The one link of an interactive card: its ::after covers the card, so the card is clickable. */
.ui-card__title :slotted(.ui-card__link) {
    color: inherit;
    text-decoration: none;
    outline: none;
}

.ui-card__title :slotted(.ui-card__link)::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
}

.ui-card__body {
    color: var(--text-secondary);
    font-size: 0.9375rem;
    line-height: 1.5;
}

.ui-card__footer {
    margin-top: auto;
}

@media (prefers-reduced-motion: reduce) {
    .ui-card--interactive {
        transition: none;
    }

    .ui-card--interactive:hover {
        transform: none;
    }
}
</style>
