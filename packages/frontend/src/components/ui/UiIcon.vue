<script lang="ts">
// feat-295 (Р7): the one icon set — inline stroke SVGs, 24×24, 1.75px, currentColor. Add an icon
// here when a screen needs it; draw it on the 24px grid with round caps and joins.
const ICONS = {
    'chevron-left': ['M15 18l-6-6 6-6'],
    menu: ['M4 6h16', 'M4 12h16', 'M4 18h16'],
    bell: ['M6 9a6 6 0 0 1 12 0c0 6.5 2.5 8 2.5 8h-17S6 15.5 6 9z', 'M10.3 20.5a2 2 0 0 0 3.4 0'],
    'help-circle': [
        'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
        'M9.2 9.2a2.9 2.9 0 0 1 5.6 1c0 1.9-2.8 2.7-2.8 2.7',
        'M12 17h.01',
    ],
    home: ['M3.5 10.5 12 3.5l8.5 7', 'M5.5 9v11.5h13V9'],
    // feat-296: the dashboard and its cards.
    'layout-grid': [
        'M4 4h6.5v6.5H4z',
        'M13.5 4H20v6.5h-6.5z',
        'M4 13.5h6.5V20H4z',
        'M13.5 13.5H20V20h-6.5z',
    ],
    user: ['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M4.5 20.5a7.5 7.5 0 0 1 15 0'],
    shield: ['M12 3.5 19.5 6v5.5c0 4.5-3.2 8-7.5 9-4.3-1-7.5-4.5-7.5-9V6z'],
    mail: [
        'M4 5.5h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1z',
        'M3.5 7 12 13l8.5-6',
    ],
    'chevron-right': ['M9 6l6 6-6 6'],
    // feat-298: UiSelect.
    'chevron-down': ['M6 9l6 6 6-6'],
    'log-out': [
        'M9 20.5H5.5a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2H9',
        'M16 16.5 20.5 12 16 7.5',
        'M20.5 12H9',
    ],
    // feat-300: support and notifications.
    'message-circle': [
        'M20.5 11.5a8.5 8.5 0 0 1-12.4 7.6L3.5 20.5l1.4-4.6A8.5 8.5 0 1 1 20.5 11.5z',
    ],
    send: ['M21 3 10.5 13.5', 'M21 3l-6.5 18-4-7.5-7.5-4z'],
    trash: [
        'M4 7h16',
        'M10 11v6',
        'M14 11v6',
        'M5.5 7l1 12.5a2 2 0 0 0 2 1.5h7a2 2 0 0 0 2-1.5l1-12.5',
        'M9 7V4.5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1V7',
    ],
} as const satisfies Record<string, readonly string[]>

export type UiIconName = keyof typeof ICONS

export const UI_ICON_NAMES = Object.keys(ICONS) as UiIconName[]
</script>

<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(
    defineProps<{
        name: UiIconName
        /** Width and height in px; the drawing keeps its 24px grid. */
        size?: number
        /** A meaningful icon's accessible name; without it the icon is decorative. */
        label?: string
    }>(),
    { size: 24, label: undefined },
)

const paths = computed(() => ICONS[props.name])
</script>

<template>
    <svg
        class="ui-icon"
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        :width="size"
        :height="size"
        fill="none"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
        stroke-linejoin="round"
        focusable="false"
        :role="label ? 'img' : undefined"
        :aria-label="label"
        :aria-hidden="label ? undefined : 'true'"
    >
        <path v-for="d in paths" :key="d" :d="d" />
    </svg>
</template>

<style scoped>
.ui-icon {
    flex-shrink: 0;
    display: block;
}
</style>
