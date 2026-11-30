<script setup lang="ts">
// feat-298 (Р9): a select drawn as UiInput, with the chevron of the icon set. The options come
// in the default slot; `v-model` is a string. `class` and `style` stay on the frame (for the
// layout), every other attribute and listener goes to the <select>.
import { computed, useAttrs } from 'vue'
import UiIcon from './UiIcon.vue'

defineOptions({ inheritAttrs: false })
withDefaults(defineProps<{ invalid?: boolean }>(), { invalid: false })
const model = defineModel<string>({ default: '' })

const attrs = useAttrs()
const frameAttrs = computed(() => ({ class: attrs.class, style: attrs.style }))
const controlAttrs = computed(() =>
    Object.fromEntries(
        Object.entries(attrs).filter(([name]) => name !== 'class' && name !== 'style'),
    ),
)
</script>

<template>
    <span class="ui-select" v-bind="frameAttrs">
        <select
            v-model="model"
            v-bind="controlAttrs"
            class="ui-input ui-select__control"
            :aria-invalid="invalid || undefined"
        >
            <slot />
        </select>
        <UiIcon class="ui-select__chevron" name="chevron-down" :size="16" />
    </span>
</template>

<style scoped src="./ui-control.css"></style>
<style scoped>
.ui-select {
    position: relative;
    display: block;
    min-width: 0;
}

.ui-select__control {
    appearance: none;
    padding-right: calc(var(--space-3) + 1.5rem);
    cursor: pointer;
    text-overflow: ellipsis;
}

.ui-select__chevron {
    position: absolute;
    top: 50%;
    right: var(--space-3);
    transform: translateY(-50%);
    color: var(--text-secondary);
    pointer-events: none;
}
</style>
