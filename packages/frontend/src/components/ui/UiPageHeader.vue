<script setup lang="ts">
// feat-296 (Р5): the head of a page — its one `h1`, a subtitle and a place for the page's actions.
// The application header (AppHeader) is the other one; a page never draws a header of its own.
withDefaults(defineProps<{ title: string; subtitle?: string }>(), { subtitle: undefined })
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
    gap: 16px;
    margin-bottom: 24px;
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
    font-size: 1.75rem;
    font-weight: 700;
    line-height: 1.2;
    letter-spacing: -0.01em;
    overflow-wrap: anywhere;
}

.ui-page-header__subtitle {
    margin: 4px 0 0;
    color: var(--text-secondary);
    font-size: 1rem;
    line-height: 1.5;
    overflow-wrap: anywhere;
}

.ui-page-header__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
}

@media (max-width: 767.98px) {
    .ui-page-header__title {
        font-size: 1.5rem;
    }
}
</style>
