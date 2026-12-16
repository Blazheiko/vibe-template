<script setup lang="ts">
import { ref, watch } from 'vue'
import UiModal from '@/components/ui/UiModal.vue'
import { withReauth } from '@/composables/useReauth'
import { adminContracts } from 'shared/contracts'
import { useApiForm } from '@/composables/useApiForm'
import { useEventBus } from '@/utils/event-bus'

// An administrator resets the second factors
// of another account. The change asks the admin to confirm it is them (step-up); the server
// refuses a reset that would leave the account without a way to sign in.

const props = defineProps<{
    open: boolean
    target: { id: string; name: string } | null
}>()

const emit = defineEmits<{ close: []; done: [message: string] }>()

const eventBus = useEventBus()
const reason = ref('')

const REASONS: Readonly<Partial<Record<string, string>>> = {
    last_sign_in_method:
        'This account has no other way to sign in. The user first sets a password with "Forgot password", then the factors can be reset.',
    reauth_required: 'Confirm it is you to reset the factors.',
    recovery_session: 'Finish recovering your own account first.',
}

const {
    busy: saving,
    formError: error,
    submit,
    reset,
} = useApiForm(adminContracts.resetUserMfa, {
    errorText: (failure) =>
        REASONS[failure.reason ?? ''] ??
        (failure.transportCode === 403
            ? 'You cannot reset this account (your own factors: use a recovery code).'
            : 'Could not reset two-step sign-in. Try again.'),
})

watch(
    () => [props.open, props.target?.id] as const,
    () => {
        reason.value = ''
        reset()
    },
)

function close() {
    if (!saving.value) emit('close')
}

async function confirm() {
    const target = props.target
    const why = reason.value.trim()
    if (target === null || saving.value || why.length < 3) return
    const flags = { signInAgain: false }
    const result = await submit(
        { params: { id: target.id }, body: { reason: why } },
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
    if (result.status === 'success') {
        emit(
            'done',
            `Two-step sign-in of ${target.name} was reset; their sessions were signed out.`,
        )
    }
}
</script>

<template>
    <!-- The frame and keyboard are UiModal's; the title stays in the content. -->
    <UiModal
        v-if="open && target !== null"
        title="Reset two-step sign-in"
        size="sm"
        testid="mfa-reset-dialog"
        @close="close"
    >
        <template #header />
        <template #default="{ titleId }">
            <h2 :id="titleId" class="role-modal__title">Reset two-step sign-in</h2>
            <p class="role-modal__who">
                {{ target.name }} loses every second factor and recovery code and is signed out
                everywhere. They keep their password.
            </p>
            <label class="role-modal__option">
                <span>Reason (goes to the audit log)</span>
                <input
                    v-model="reason"
                    maxlength="200"
                    data-modal-initial-focus
                    data-testid="mfa-reset-reason"
                />
            </label>
            <p v-if="error !== null" class="role-modal__error" role="alert">{{ error }}</p>
            <div class="role-modal__actions">
                <button type="button" class="role-modal__btn" :disabled="saving" @click="close">
                    Cancel
                </button>
                <button
                    type="button"
                    class="role-modal__btn role-modal__btn--primary"
                    :disabled="reason.trim().length < 3 || saving"
                    data-testid="mfa-reset-confirm"
                    @click="confirm"
                >
                    {{ saving ? 'Resetting...' : 'Reset' }}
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
