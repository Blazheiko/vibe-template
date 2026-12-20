<script setup lang="ts">
// The head of a page — its one `h1`, a subtitle and a place for the page's actions.
// The application header (AppHeader) is the other one; a page never draws a header of its own.
// `subtitle` takes undefined too: UiReadingPage passes its own optional subtitle through.
defineProps<{ title: string; subtitle?: string | undefined }>()
</script>

<template>
    <header class="ui-page-header">
        <div v-if="$slots.leading" class="ui-page-header__leading">
            <slot name="leading" />
        </div>
        <div class="ui-page-header__text">
            <h1 class="ui-page-header__title">{{ title }}</h1>
            <p v-if="subtitle || $slots.subtitle" class="ui-page-header__subtitle">
                <slot name="subtitle">{{ subtitle }}</slot>
            </p>
        </div>
        <div v-if="$slots.actions" class="ui-page-header__actions">
            <slot name="actions" />
        </div>
    </header>
</template>

<style scoped>
.ui-page-header {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--space-4);
    margin-bottom: var(--space-6);
}

.ui-page-header__leading {
    flex-shrink: 0;
}

.ui-page-header__text {
    flex: 1 1 240px;
    min-width: 0;
}

.ui-page-header__title {
    margin: 0;
    color: var(--text-primary);
    font-size: var(--font-size-2xl);
    font-weight: var(--font-weight-semibold);
    line-height: var(--line-height-tight);
    letter-spacing: -0.01em;
    overflow-wrap: anywhere;
}

.ui-page-header__subtitle {
    margin: var(--space-1) 0 0;
    color: var(--text-secondary);
    font-size: var(--font-size-md);
    line-height: var(--line-height-base);
    overflow-wrap: anywhere;
}

.ui-page-header__actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
}

@media (max-width: 767.98px) {
    .ui-page-header__title {
        font-size: var(--font-size-xl);
    }
}
</style>
