<script setup lang="ts">
// feat-298 (stories 56–57): one section of the account page. feat-334: one column on every
// width — the title and what the section is for, then the controls in a card below them. The
// two desktop columns are the page's (navigation | sections, UserAccount.vue). `id` is the
// anchor of the section navigation (account-sections.ts).
import { computed, onBeforeUnmount, onMounted, ref, useId, useTemplateRef } from 'vue'
import UiCard from '@/components/ui/UiCard.vue'
import { recallHeight, rememberHeight } from './section-heights'
import type { AccountSectionId } from './account-sections'

const props = defineProps<{
    id: AccountSectionId
    title: string
    description?: string
    /**
     * feat-350: the section's first data has not come yet. While it is busy the section keeps
     * the height it had when the page was last left at this width, so Back to the page lands
     * at the saved coordinate: the sections above do not change height under the window when
     * their data comes (scroll anchoring would move the window with them).
     */
    busy?: boolean
}>()

const headingId = useId()
const section = useTemplateRef<HTMLElement>('section')
const reserved = ref<number | null>(null)

onMounted(() => {
    if (!props.busy || section.value === null) return
    reserved.value = recallHeight(props.id, section.value.getBoundingClientRect().width)
})

onBeforeUnmount(() => {
    if (props.busy || section.value === null) return
    const box = section.value.getBoundingClientRect()
    rememberHeight(props.id, box.width, box.height)
})

const style = computed(() =>
    props.busy && reserved.value !== null
        ? { minHeight: `${String(reserved.value)}px` }
        : undefined,
)
</script>

<template>
    <section
        :id="id"
        ref="section"
        class="account-section"
        :aria-labelledby="headingId"
        :aria-busy="busy ? 'true' : undefined"
        :style="style"
    >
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
    /* A reserved min-height (busy) goes to the card: the intro keeps its own height. The card's
       row is implicit, so a section without a card has no empty row and no gap. */
    grid-template-rows: auto;
    grid-auto-rows: 1fr;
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
</style>
