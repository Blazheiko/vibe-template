<script setup lang="ts">
// feat-350 (T9, Р4, Р5): a page for the e2e scroll scenarios only (e2e/mock/query-scroll.spec.ts).
// Its route exists only in a build with VITE_E2E_SCROLL_FIXTURE=true (the mock e2e build), so the
// normal build has neither the route nor this chunk. A long list with anchors: `#filters`, `#1abc`
// (an id that is not a valid selector) below the first screen, `#results` in the middle. The
// buttons sit in a fixed bar, so pressing one never scrolls the window to it.
import { useRouter } from 'vue-router'

const router = useRouter()

const ROWS_PER_BLOCK = 25
const rows = (block: number): number[] =>
    Array.from({ length: ROWS_PER_BLOCK }, (_, index) => block * ROWS_PER_BLOCK + index + 1)

const pushPage = (page: number): void => {
    void router.push({ query: { page: String(page) } })
}
const replacePage = (page: number): void => {
    void router.replace({ query: { page: String(page) } })
}
const pushSort = (sort: string): void => {
    void router.push({ query: { sort }, hash: '#results' })
}
const pushFilters = (): void => {
    void router.push({ query: { ...router.currentRoute.value.query }, hash: '#filters' })
}
</script>

<template>
    <div class="scroll-fixture" data-testid="scroll-fixture">
        <h1>Scroll fixture</h1>
        <ol class="rows">
            <li v-for="row in rows(0)" :key="row">Row {{ row }}</li>
        </ol>
        <section id="1abc" class="anchor" data-testid="section-1abc">Section 1abc</section>
        <ol class="rows">
            <li v-for="row in rows(1)" :key="row">Row {{ row }}</li>
        </ol>
        <section id="results" class="anchor" data-testid="section-results">Results</section>
        <ol class="rows">
            <li v-for="row in rows(2)" :key="row">Row {{ row }}</li>
        </ol>
        <section id="filters" class="anchor" data-testid="section-filters">Filters</section>
        <ol class="rows">
            <li v-for="row in rows(3)" :key="row">Row {{ row }}</li>
        </ol>

        <div class="actions">
            <button type="button" data-testid="push-page-2" @click="pushPage(2)">
                push ?page=2
            </button>
            <button type="button" data-testid="replace-page-3" @click="replacePage(3)">
                replace ?page=3
            </button>
            <button type="button" data-testid="push-sort-date" @click="pushSort('date')">
                push ?sort=date#results
            </button>
            <button type="button" data-testid="push-filters" @click="pushFilters">
                push #filters
            </button>
        </div>
    </div>
</template>

<style scoped>
.scroll-fixture {
    padding: var(--space-4);
}

.rows {
    margin: 0;
}

.rows li {
    height: 48px;
}

.anchor {
    padding: var(--space-4);
    border: 1px solid var(--border-subtle);
}

.actions {
    position: fixed;
    right: var(--space-4);
    bottom: var(--space-4);
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
}
</style>
