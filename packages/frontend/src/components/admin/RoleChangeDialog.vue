<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Role } from 'shared/access'
import UiModal from '@/components/ui/UiModal.vue'
import { withReauth } from '@/composables/useReauth'
import { useEventBus } from '@/utils/event-bus'
import { adminContracts } from 'shared/contracts'
import { useApiForm } from '@/composables/useApiForm'
import {
    roleChangeErrorKey,
    roleLabelKey,
    roleOptionsFor,
    type RoleTarget,
} from '@/views/admin/role-options'

// Change the role of one user. Offers only the
// roles the actor's delegation policy allows; the server checks everything again.

const props = defineProps<{
    open: boolean
    actorRole: Role
    target: (RoleTarget & { name: string }) | null
}>()

const emit = defineEmits<{
    close: []
    changed: [role: Role]
}>()

const { t } = useI18n()
const eventBus = useEventBus()
const selected = ref<Role | null>(null)
const {
    busy: saving,
    formError: error,
    submit,
    reset,
} = useApiForm(adminContracts.setUserRole, {
    errorText: (failure) => t(roleChangeErrorKey(failure.transportCode, failure.reason)),
})

const options = computed(() =>
    props.target === null ? [] : roleOptionsFor(props.actorRole, props.target),
)

watch(
    () => [props.open, props.target?.id] as const,
    () => {
        selected.value = null
        reset()
    },
)

function close() {
    if (!saving.value) emit('close')
}

async function save() {
    const target = props.target
    const role = selected.value
    if (target === null || role === null || saving.value) return
    // The change asks the admin to confirm it is them (step-up dialog); the form stays busy
    // meanwhile.
    const flags = { signInAgain: false }
    const result = await submit(
        { params: { id: target.id }, body: { role } },
        {
            around: async (run) => {
                const outcome = await withReauth(run)
                flags.signInAgain = outcome.signInAgain
                return outcome.response
            },
        },
    )
    if (flags.signInAgain) {
        reset()
        eventBus.emit('sign_in_again', '/admin/users')
        return
    }
    if (result.status === 'success') emit('changed', result.data.user.role)
}
</script>

<template>
    <!-- The frame and keyboard are UiModal's; the title stays in the content. -->
    <UiModal
        v-if="open && target !== null"
        :title="t('admin.roleDialog.title')"
        size="sm"
        @close="close"
    >
        <template #header />
        <template #default="{ titleId }">
            <h2 :id="titleId" class="role-modal__title">{{ t('admin.roleDialog.title') }}</h2>
            <p class="role-modal__who">
                {{ target.name }} · {{ t('admin.roleDialog.now') }}
                <strong>{{ t(roleLabelKey(target.role)) }}</strong>
            </p>
            <fieldset class="role-modal__options">
                <legend class="role-modal__legend">{{ t('admin.roleDialog.newRole') }}</legend>
                <label
                    v-for="option in options"
                    :key="option.role"
                    class="role-modal__option"
                    :class="{ 'is-disabled': option.disabledReasonKey !== null }"
                >
                    <input
                        v-model="selected"
                        type="radio"
                        name="role"
                        :value="option.role"
                        :disabled="option.disabledReasonKey !== null || saving"
                    />
                    <span>{{ t(roleLabelKey(option.role)) }}</span>
                    <small v-if="option.disabledReasonKey !== null">
                        {{ t(option.disabledReasonKey) }}
                    </small>
                </label>
            </fieldset>
            <p v-if="error !== null" class="role-modal__error" role="alert">{{ error }}</p>
            <div class="role-modal__actions">
                <button type="button" class="role-modal__btn" :disabled="saving" @click="close">
                    {{ t('admin.roleDialog.cancel') }}
                </button>
                <button
                    type="button"
                    class="role-modal__btn role-modal__btn--primary"
                    :disabled="selected === null || saving"
                    @click="save"
                >
                    {{ saving ? t('admin.roleDialog.saving') : t('admin.roleDialog.title') }}
                </button>
            </div>
        </template>
    </UiModal>
</template>

<style scoped>
.role-modal__title {
    margin: 0 0 8px;
    font-size: 1.0625rem;
    font-weight: 600;
}

.role-modal__who {
    margin: 0 0 16px;
    color: var(--text-secondary);
}

.role-modal__options {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 0;
    padding: 0;
    border: 0;
}

.role-modal__legend {
    margin-bottom: 8px;
    font-size: 0.8125rem;
    color: var(--text-secondary);
}

.role-modal__option {
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
}

.role-modal__option.is-disabled {
    cursor: not-allowed;
    opacity: 0.6;
}

.role-modal__option small {
    color: var(--text-secondary);
}

.role-modal__error {
    margin: 12px 0 0;
    color: var(--error-color, #d33);
}

.role-modal__actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 20px;
}

.role-modal__btn {
    padding: 8px 14px;
    border-radius: 8px;
    border: 1px solid var(--border-color);
    background: transparent;
    color: inherit;
    cursor: pointer;
}

.role-modal__btn--primary {
    background: var(--accent-color);
    border-color: var(--accent-color);
    color: var(--on-accent);
}

.role-modal__btn:disabled {
    cursor: not-allowed;
    opacity: 0.6;
}
</style>
