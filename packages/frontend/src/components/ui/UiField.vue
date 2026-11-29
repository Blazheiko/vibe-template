<script setup lang="ts">
// feat-286: a labelled form field. The control comes in the slot, which receives what it must
// carry: `describedBy` (the error, when there is one) and `invalid`.
import { useId } from 'vue'

const props = defineProps<{
    label: string
    /** The message under the field; an empty string is no error. */
    error?: string
    /** The id of the error element; generated unless given (a page may need a stable one). */
    errorId?: string
    errorTestid?: string
}>()

const generatedId = useId()
const errorElementId = props.errorId ?? `${generatedId}-error`
</script>

<template>
    <label class="ui-field">
        <span class="ui-field-label">{{ label }}</span>
        <slot :described-by="errorElementId" :invalid="Boolean(error)" />
        <small
            v-if="error"
            :id="errorElementId"
            class="ui-field-error"
            role="alert"
            :data-testid="errorTestid"
        >
            {{ error }}
        </small>
    </label>
</template>

<style scoped>
.ui-field {
    display: grid;
    gap: 6px;
}

.ui-field-error {
    color: var(--danger-color, #c0392b);
}
</style>
