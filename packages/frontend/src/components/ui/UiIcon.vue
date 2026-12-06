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
    // feat-354: the feature cards of the sign-in page (support, account, notifications).
    headset: [
        'M4 14.5V12a8 8 0 0 1 16 0v2.5',
        'M4 14.5h1.75A1.75 1.75 0 0 1 7.5 16.25v2A1.75 1.75 0 0 1 5.75 20H5.5A1.5 1.5 0 0 1 4 18.5z',
        'M20 14.5h-1.75a1.75 1.75 0 0 0-1.75 1.75v2A1.75 1.75 0 0 0 18.25 20h.25a1.5 1.5 0 0 0 1.5-1.5z',
        'M20 18.5v.5a2.5 2.5 0 0 1-2.5 2.5H14',
    ],
    'user-cog': [
        'M9.5 11.5a3.75 3.75 0 1 0 0-7.5 3.75 3.75 0 0 0 0 7.5z',
        'M3 20.5a6.5 6.5 0 0 1 8.75-6.1',
        'M17.25 19.5a2.25 2.25 0 1 0 0-4.5 2.25 2.25 0 0 0 0 4.5z',
        'M17.25 12.5v1.15',
        'M17.25 20.85V22',
        'M12.5 17.25h1.15',
        'M20.85 17.25H22',
        'M13.89 13.89l.81.81',
        'M19.8 19.8l.81.81',
        'M13.89 20.61l.81-.81',
        'M19.8 14.7l.81-.81',
    ],
    'smartphone-notification': [
        'M14.5 10.75v8.75a2 2 0 0 1-2 2h-6a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2h5.25',
        'M8.5 18.5h2',
        'M18 9.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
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
