<script setup lang="ts">
// feat-286: a labelled form field. The control comes in the slot, which receives what it must
// carry: `describedBy` (the id of the error while it is shown, otherwise undefined), `invalid`
// and `controlId`.
//
// The field is a <label> around its control. feat-290: with `controlId` it is a <div> whose
// <label for> names that one control: for a field with more than one (a filter next to a
// select), since a <label> names only the first control inside it.
import { computed, useId } from 'vue'

const props = defineProps<{
    label: string
    /** The message under the field; an empty string is no error. */
    error?: string
    /** The id of the error element; generated unless given (a page may need a stable one). */
    errorId?: string
    errorTestid?: string
    /** The id of the control the label names; makes the field a <div> with <label for>. */
    controlId?: string
}>()

const generatedId = useId()
const errorElementId = computed(() => props.errorId ?? `${generatedId}-error`)
// feat-290: no aria-describedby pointing at an error that is not in the DOM.
const describedBy = computed(() => (props.error ? errorElementId.value : undefined))
</script>

<template>
    <component :is="controlId ? 'div' : 'label'" class="ui-field">
        <label v-if="controlId" class="ui-field-label" :for="controlId">{{ label }}</label>
        <span v-else class="ui-field-label">{{ label }}</span>
        <slot :described-by="describedBy" :invalid="Boolean(error)" :control-id="controlId" />
        <small
            v-if="error"
            :id="errorElementId"
            class="ui-field-error"
            role="alert"
            :data-testid="errorTestid"
        >
            {{ error }}
        </small>
    </component>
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
