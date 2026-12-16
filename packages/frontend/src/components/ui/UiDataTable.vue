<script setup lang="ts" generic="T">
import UiButton from './UiButton.vue'
import UiEmptyState from './UiEmptyState.vue'
import UiSkeleton from './UiSkeleton.vue'

// A table card that only shows rows: the columns, a skeleton while the rows load, an empty state,
// and "Load more". It reads no data and sorts, filters or selects nothing: the list under it
// (`usePagedList` or any other) owns the rows, the parent owns what a click does.
//
// In a flex column the card fills the height left under the page's header and filters and scrolls
// its rows itself, so the header row stays on screen (a short window gives it `min-height`).

export interface UiDataTableColumn {
    /** The field of a row a cell shows, and the name of the slot `cell-<key>` that replaces it. */
    key: string
    label: string
    /** A class for the cells of the column (`<td>`, not the header). */
    class?: string
    /** The label is for screen readers only (a column of buttons). */
    hideLabel?: boolean
}

const props = withDefaults(
    defineProps<{
        columns: readonly UiDataTableColumn[]
        rows: readonly T[]
        /** The `:key` of a row: stable across pages. */
        rowKey: (row: T) => string | number
        /** The rows are being read: skeleton rows take their place. */
        loading?: boolean
        /** What a screen reader hears while the rows load. */
        loadingLabel?: string
        /** The heading of the empty state. */
        emptyTitle?: string
        /** A row can be opened: it takes the pointer, the focus and Enter. */
        clickable?: boolean
        hasMore?: boolean
        loadingMore?: boolean
        moreLabel?: string
        moreLoadingLabel?: string
        skeletonRows?: number
        /** The `data-testid` prefix: `<id>-loading`, `<id>-empty`, `<id>-load-more`. */
        testId?: string
    }>(),
    {
        loading: false,
        loadingLabel: 'Loading',
        emptyTitle: 'Nothing found',
        clickable: false,
        hasMore: false,
        loadingMore: false,
        moreLabel: 'Load more',
        moreLoadingLabel: 'Loading...',
        skeletonRows: 6,
        testId: undefined,
    },
)

const emit = defineEmits<{
    rowClick: [row: T]
    loadMore: []
}>()

defineSlots<{
    /** The whole `<tr>` of a row (and any detail rows after it), instead of the cells. */
    row?(props: { row: T }): unknown
    /** The text of a cell, instead of the field of the row. */
    [cell: `cell-${string}`]: ((props: { row: T }) => unknown) | undefined
    /** What the card shows instead of the empty state. */
    empty?(): unknown
    /** Under the rows, above "Load more" (an inline error). */
    footer?(): unknown
}>()

const idOf = (suffix: string): string | undefined =>
    props.testId === undefined ? undefined : `${props.testId}-${suffix}`

const valueOf = (row: T, key: string): string => {
    const value = (row as Record<string, unknown>)[key]
    return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
        ? String(value)
        : ''
}

function open(row: T): void {
    if (props.clickable) emit('rowClick', row)
}
</script>

<template>
    <div class="ui-data-table" :aria-busy="loading || loadingMore || undefined">
        <table class="ui-data-table__table">
            <thead>
                <tr>
                    <th v-for="column in columns" :key="column.key" scope="col">
                        <span v-if="column.hideLabel" class="visually-hidden">{{
                            column.label
                        }}</span>
                        <template v-else>{{ column.label }}</template>
                    </th>
                </tr>
            </thead>
            <tbody v-if="loading" :data-testid="idOf('loading')" role="status">
                <tr v-for="n in skeletonRows" :key="n" class="ui-data-table__skeleton-row">
                    <td v-for="column in columns" :key="column.key" :class="column.class">
                        <UiSkeleton />
                    </td>
                </tr>
                <tr class="visually-hidden">
                    <td :colspan="columns.length">{{ loadingLabel }}</td>
                </tr>
            </tbody>
            <tbody v-else-if="rows.length === 0">
                <tr>
                    <td
                        :colspan="columns.length"
                        class="ui-data-table__empty"
                        :data-testid="idOf('empty')"
                    >
                        <slot name="empty"><UiEmptyState :title="emptyTitle" /></slot>
                    </td>
                </tr>
            </tbody>
            <tbody v-else>
                <template v-for="row in rows" :key="rowKey(row)">
                    <slot name="row" :row="row">
                        <tr
                            class="ui-data-table__row"
                            :class="{ 'ui-data-table__row--clickable': clickable }"
                            :tabindex="clickable ? 0 : undefined"
                            @click="open(row)"
                            @keydown.enter.self="open(row)"
                        >
                            <td v-for="column in columns" :key="column.key" :class="column.class">
                                <slot :name="`cell-${column.key}`" :row="row">{{
                                    valueOf(row, column.key)
                                }}</slot>
                            </td>
                        </tr>
                    </slot>
                </template>
            </tbody>
        </table>

        <slot name="footer" />

        <div v-if="hasMore && !loading" class="ui-data-table__more">
            <UiButton
                variant="primary"
                :loading="loadingMore"
                :data-testid="idOf('load-more')"
                @click="emit('loadMore')"
            >
                {{ loadingMore ? moreLoadingLabel : moreLabel }}
            </UiButton>
        </div>
    </div>
</template>

<style scoped>
.ui-data-table {
    flex: 1 1 0;
    min-height: 16rem;
    overflow: auto;
    background-color: var(--surface-1);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-card);
}

.ui-data-table__table {
    width: 100%;
    border-collapse: separate;
    border-spacing: 0;
    color: var(--text-primary);
    font-size: var(--font-size-base);
    line-height: var(--line-height-snug);
}

.ui-data-table__table :deep(> thead > tr > th),
.ui-data-table__table :deep(> tbody > tr > td) {
    padding: var(--space-2) var(--space-3);
    border-bottom: 1px solid var(--border-subtle);
    text-align: left;
    vertical-align: middle;
}

.ui-data-table__table :deep(> thead > tr > th) {
    position: sticky;
    top: 0;
    z-index: 1;
    background-color: var(--surface-1);
    color: var(--text-secondary);
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
    white-space: nowrap;
}

.ui-data-table__table :deep(> tbody > tr:last-child > td) {
    border-bottom: none;
}

.ui-data-table__row--clickable {
    cursor: pointer;
    transition: background-color var(--duration-fast) var(--ease-standard);
}

.ui-data-table__row--clickable:hover {
    background-color: var(--surface-2);
}

.ui-data-table__row--clickable:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: -2px;
}

.ui-data-table__empty {
    padding: 0;
}

.ui-data-table__more {
    display: flex;
    justify-content: center;
    padding: var(--space-4);
}

/* In print the card is as tall as its rows and does not scroll, so the whole table is printed. */
@media print {
    .ui-data-table {
        flex: none;
        height: auto;
        overflow: visible;
    }

    .ui-data-table__more {
        display: none;
    }
}
</style>
