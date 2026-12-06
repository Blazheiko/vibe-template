<script setup lang="ts">
// feat-301 (story 63): the frame of a legal or service page — one centred column of at most
// 720px under the page's UiPageHeader, with text set for long reading (16px+, line height 1.7,
// spaced paragraphs and headings). The page's own content goes in the default slot, its buttons
// in `actions` (below the text). feat-350 (Р1): a short page fills the window under the header
// (`--app-header-offset`, App.vue) and does not scroll.
import UiPageHeader from './UiPageHeader.vue'

withDefaults(defineProps<{ title?: string; subtitle?: string }>(), {
    title: undefined,
    subtitle: undefined,
})
</script>

<template>
    <main class="ui-reading-page">
        <div class="ui-reading-page__column">
            <UiPageHeader v-if="title" :title="title" :subtitle="subtitle" />
            <div class="ui-reading-page__body">
                <slot />
            </div>
            <div v-if="$slots.actions" class="ui-reading-page__actions">
                <slot name="actions" />
            </div>
        </div>
    </main>
</template>

<style scoped>
.ui-reading-page {
    min-height: calc(100dvh - var(--app-header-offset, 0px));
    padding: var(--space-8) var(--space-4) var(--space-12);
    background-color: var(--surface-0);
    color: var(--text-primary);
}

.ui-reading-page__column {
    max-width: 45rem;
    margin: 0 auto;
}

.ui-reading-page__body {
    color: var(--text-primary);
    font-size: var(--font-size-md);
    line-height: 1.7;
    overflow-wrap: break-word;
}

.ui-reading-page__body :deep(p),
.ui-reading-page__body :deep(ul),
.ui-reading-page__body :deep(ol) {
    margin: 0 0 var(--space-4);
}

.ui-reading-page__body :deep(:last-child) {
    margin-bottom: 0;
}

.ui-reading-page__body :deep(h2) {
    margin: var(--space-8) 0 var(--space-3);
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
    line-height: var(--line-height-tight);
}

.ui-reading-page__body :deep(li + li) {
    margin-top: var(--space-1);
}

.ui-reading-page__body :deep(a) {
    color: var(--accent-text);
    text-decoration: underline;
    text-underline-offset: 2px;
}

.ui-reading-page__actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
    margin-top: var(--space-6);
}

@media (max-width: 767.98px) {
    .ui-reading-page {
        padding-top: var(--space-6);
    }
}
</style>
