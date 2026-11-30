<script setup lang="ts">
// feat-298 (stories 56–57): one section of the account page. From 1024px it is two columns —
// the title and what the section is for on the left, the controls in a card on the right; below
// that, one column. `id` is the anchor of the section navigation (account-sections.ts).
import { useId } from 'vue'
import UiCard from '@/components/ui/UiCard.vue'
import type { AccountSectionId } from './account-sections'

defineProps<{
    id: AccountSectionId
    title: string
    description?: string
}>()

const headingId = useId()
</script>

<template>
    <section :id="id" class="account-section" :aria-labelledby="headingId">
        <div class="account-section__intro">
            <h2 :id="headingId" class="account-section__title">{{ title }}</h2>
            <p v-if="description" class="account-section__description">{{ description }}</p>
        </div>
        <UiCard class="account-section__card">
            <slot />
        </UiCard>
    </section>
</template>

<style scoped>
.account-section {
    display: grid;
    gap: var(--space-3);
    min-width: 0;
}

.account-section__intro {
    min-width: 0;
}

.account-section__title {
    margin: 0;
    color: var(--text-primary);
    font-size: var(--font-size-md);
    font-weight: var(--font-weight-semibold);
    line-height: var(--line-height-snug);
}

.account-section__description {
    margin: var(--space-1) 0 0;
    color: var(--text-secondary);
    font-size: var(--font-size-sm);
    line-height: var(--line-height-base);
}

/* The card's body is --text-secondary for card prose; the controls read as primary text. */
.account-section__card :deep(.ui-card__body) {
    color: var(--text-primary);
}

@media (min-width: 1024px) {
    .account-section {
        grid-template-columns: minmax(0, 15rem) minmax(0, 1fr);
        gap: var(--space-8);
        align-items: start;
    }
}
</style>
