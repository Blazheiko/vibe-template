<script setup lang="ts">
import { useId } from 'vue'

// feat-311: one section of the app menu's accordion: its header and the collapsible items. The
// menu decides which section is open (one at a time), so the section only reports a click.
defineProps<{
    open: boolean
    label: string
    /** The `d` of the header's 18×18 filled icon. */
    icon: string
}>()

const emit = defineEmits<{ toggle: [] }>()

// feat-279: the header controls the items by id; a closed section is inert, so Tab skips its items.
const id = useId()
</script>

<template>
    <button
        type="button"
        class="group-header"
        :aria-expanded="open"
        :aria-controls="id"
        @click.stop="emit('toggle')"
    >
        <div class="group-header-left">
            <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                width="18"
                height="18"
                fill="currentColor"
            >
                <path :d="icon" />
            </svg>
            <span>{{ label }}</span>
        </div>
        <svg
            class="chevron"
            :class="{ open }"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            width="16"
            height="16"
            fill="currentColor"
        >
            <path d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z" />
        </svg>
    </button>

    <div :id="id" class="group-items" :class="{ expanded: open }" :inert="!open">
        <div class="group-items-inner">
            <slot />
        </div>
    </div>
</template>

<style scoped>
.group-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    padding: 9px 15px;
    background: none;
    border: none;
    cursor: pointer;
    color: var(--text-primary);
    font-size: var(--font-size-xs);
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    transition: color 0.15s ease;
}

.group-header:hover {
    color: var(--text-primary);
    opacity: 0.85;
}

.group-header-left {
    display: flex;
    align-items: center;
    gap: 8px;
}

.chevron {
    transition: transform 0.25s cubic-bezier(0.4, 0, 0.2, 1);
    flex-shrink: 0;
    opacity: 0.6;
}

.chevron.open {
    transform: rotate(180deg);
}

/* The height animates through the grid rows. */
.group-items {
    display: grid;
    grid-template-rows: 0fr;
    transition: grid-template-rows 0.28s cubic-bezier(0.4, 0, 0.2, 1);
    overflow: hidden;
}

.group-items.expanded {
    grid-template-rows: 1fr;
}

.group-items-inner {
    min-height: 0;
    overflow: hidden;
    margin-left: 10px;
    padding-left: 10px;
    margin-bottom: 4px;
}
</style>
