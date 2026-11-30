<script setup lang="ts">
// feat-300 (story 61): the placeholder of content that is still loading, in place of a spinner.
// It is decorative: the region that holds it says "loading" (`role="status"`, `aria-busy`).
withDefaults(
    defineProps<{
        /** `line` is a line of text, `block` a box, `circle` an avatar or an icon. */
        shape?: 'line' | 'block' | 'circle'
        width?: string
        height?: string
    }>(),
    { shape: 'line', width: undefined, height: undefined },
)
</script>

<template>
    <span
        class="ui-skeleton"
        :class="`ui-skeleton--${shape}`"
        :style="{ width, height }"
        aria-hidden="true"
    ></span>
</template>

<style scoped>
.ui-skeleton {
    display: block;
    flex-shrink: 0;
    max-width: 100%;
    background-color: var(--surface-2);
    background-image: linear-gradient(
        90deg,
        transparent 0%,
        color-mix(in srgb, var(--surface-1) 60%, transparent) 50%,
        transparent 100%
    );
    background-size: 200% 100%;
    background-repeat: no-repeat;
    animation: ui-skeleton-shimmer 1.4s var(--ease-standard) infinite;
}

.ui-skeleton--line {
    width: 100%;
    height: 0.875em;
    border-radius: var(--radius-badge);
}

.ui-skeleton--block {
    width: 100%;
    height: 3rem;
    border-radius: var(--radius-control);
}

.ui-skeleton--circle {
    width: 2.5rem;
    height: 2.5rem;
    border-radius: 50%;
}

@keyframes ui-skeleton-shimmer {
    from {
        background-position: 150% 0;
    }

    to {
        background-position: -50% 0;
    }
}

@media (prefers-reduced-motion: reduce) {
    .ui-skeleton {
        animation: none;
        background-image: none;
    }
}
</style>
