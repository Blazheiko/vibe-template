<script setup lang="ts">
// feat-312: the 20×20 filled icon of a menu item (the menu's own icons, not the stroked UiIcon).
defineProps<{
    /** The `d` of the icon's path, from menu-items.ts. */
    d: string
}>()
</script>

<template>
    <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        width="20"
        height="20"
        fill="currentColor"
    >
        <path :d="d" />
    </svg>
</template>
