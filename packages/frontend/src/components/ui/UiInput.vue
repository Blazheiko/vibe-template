<script setup lang="ts">
// feat-298 (Р9, story 58): a text field. It is the <input> itself, so `name`, `autocomplete`,
// `placeholder`, `aria-*`, `data-testid` and listeners pass straight to it; `v-model` is a string.
// Inside UiField give it the slot's `describedBy` and `invalid`.
withDefaults(
    defineProps<{
        type?: 'text' | 'email' | 'password' | 'search' | 'tel' | 'url'
        invalid?: boolean
    }>(),
    { type: 'text', invalid: false },
)
const model = defineModel<string>({ default: '' })
</script>

<template>
    <input
        v-model="model"
        :type="type"
        class="ui-input"
        :class="{ 'ui-input--invalid': invalid }"
        :aria-invalid="invalid || undefined"
    />
</template>

<style scoped src="./ui-control.css"></style>
