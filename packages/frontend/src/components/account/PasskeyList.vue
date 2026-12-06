<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Passkey } from 'shared/responses'
import type { PasskeyRegisterInput } from 'shared/schemas'
import { createPasskey, passkeysSupported } from '@/composables/usePasskeys'
import { withReauth } from '@/composables/useReauth'
import { passkeyApi } from '@/utils/api'
import { useEventBus } from '@/utils/event-bus'
import { getErrorReason } from '@/utils/response-normalizer'
import UiButton from '@/components/ui/UiButton.vue'
import UiConfirmDialog from '@/components/ui/UiConfirmDialog.vue'
import UiInput from '@/components/ui/UiInput.vue'

// feat-246 (docs/plan/passkeys-mfa-plan.md, Р6, Р12, Р15): the passkeys of the account in the
// sign-in security section. Adding and removing go through the step-up dialog; a first passkey
// brings the recovery codes, which the section shows once. feat-256 (docs/plan/
// mfa-review-fixes-7-plan.md, item 4): a registration is kept from before it is sent until a final
// answer. After a failure whose outcome is unknown (no answer, a 5xx, 408, 429) the key may be
// stored already while the session write failed (R+ of the recovery wizard): "Try again" sends
// the same request, which the server finishes by its enrollment id, instead of a new
// registration that would replace the enrollment.
const props = defineProps<{
    /** A first factor needs a verified contact (Р12); the server says it again anyway. */
    canAdd: boolean
    inRecovery: boolean
    /** The replacement factor was installed in this recovery session (R+). */
    recoveryReplaced: boolean
}>()
// `settled`: the first list has come or failed (feat-350, the section's busy state).
const emit = defineEmits<{ changed: []; codes: [codes: string[]]; settled: [] }>()

const { t } = useI18n()
const eventBus = useEventBus()

const supported = ref(false)
const passkeys = ref<Passkey[]>([])
const busy = ref(false)
const message = ref('')
const renaming = ref<{ id: string; name: string } | null>(null)
const removing = ref<Passkey | null>(null)
/** The registration whose outcome is unknown: "Try again" sends exactly this one. */
const pendingRegistration = ref<PasskeyRegisterInput | null>(null)

/** No answer (0), a 5xx, a timeout (408) or the rate limit (429): the outcome is unknown. */
const outcomeUnknown = (status: number | undefined): boolean =>
    status === undefined || status === 0 || status >= 500 || status === 408 || status === 429

const REASONS = new Map<string, string>([
    ['recovery_contact_required', 'account.mfa.errorContact'],
    ['passkey_limit', 'account.passkeys.errorLimit'],
    ['passkey_exists', 'account.passkeys.errorExists'],
    ['enrollment_not_found', 'account.mfa.errorSetupExpired'],
    ['enrollment_used', 'account.mfa.errorSetupExpired'],
    ['last_sign_in_method', 'account.passkeys.errorLast'],
    // feat-248 (Р12): the factor a staff role needs stays.
    ['mfa_required_for_role', 'account.mfa.errorStaffFactor'],
    ['recovery_session', 'account.mfa.errorRecoveryOrder'],
    ['invalid_code', 'account.passkeys.errorRejected'],
])
const explain = (data: unknown): string =>
    t(REASONS.get(getErrorReason(data) ?? '') ?? 'account.mfa.errorGeneric')

const signInAgain = (): void => {
    eventBus.emit('sign_in_again', '/account')
}

const date = (iso: string | null): string =>
    iso === null ? t('account.passkeys.never') : new Date(iso).toLocaleDateString()

async function load(): Promise<void> {
    const { data } = await passkeyApi.list()
    if (data?.status === 'success') passkeys.value = data.passkeys
}

async function add(): Promise<void> {
    message.value = ''
    busy.value = true
    try {
        const outcome = await withReauth(() => passkeyApi.registerOptions())
        if (outcome.signInAgain) {
            signInAgain()
            return
        }
        const { data } = outcome.response
        if (data?.status !== 'success') {
            message.value = explain(data)
            return
        }
        const created = await createPasskey(data.options)
        if (!created.ok) {
            message.value =
                created.failure === 'exists'
                    ? t('account.passkeys.errorExists')
                    : created.failure === 'cancelled'
                      ? t('account.passkeys.cancelled')
                      : t('account.passkeys.errorRejected')
            return
        }
        await register({ enrollmentId: data.enrollmentId, response: created.value })
    } finally {
        busy.value = false
    }
}

/** Sends a registration, kept until its final answer. */
async function register(body: PasskeyRegisterInput): Promise<void> {
    pendingRegistration.value = body
    const stored = await passkeyApi.register(body)
    if (stored.data?.status !== 'success') {
        const unknown = stored.data === null || outcomeUnknown(stored.error?.transportCode)
        if (!unknown) pendingRegistration.value = null
        message.value = unknown ? t('account.passkeys.errorRetry') : explain(stored.data)
        return
    }
    pendingRegistration.value = null
    message.value = t('account.passkeys.added')
    if (stored.data.recoveryCodes !== null) emit('codes', stored.data.recoveryCodes)
    await load()
    emit('changed')
}

async function retryRegistration(): Promise<void> {
    const pending = pendingRegistration.value
    if (pending === null) return
    message.value = ''
    busy.value = true
    try {
        await register(pending)
    } finally {
        busy.value = false
    }
}

async function saveName(): Promise<void> {
    if (renaming.value === null) return
    const { id, name } = renaming.value
    if (name.trim() === '') return
    busy.value = true
    try {
        const { data } = await passkeyApi.rename(id, name.trim())
        if (data?.status !== 'success') {
            message.value = explain(data)
            return
        }
        renaming.value = null
        await load()
    } finally {
        busy.value = false
    }
}

async function remove(): Promise<void> {
    const target = removing.value
    removing.value = null
    if (target === null) return
    message.value = ''
    busy.value = true
    try {
        const outcome = await withReauth(() => passkeyApi.remove(target.id))
        if (outcome.signInAgain) {
            signInAgain()
            return
        }
        const { data } = outcome.response
        message.value = data?.status === 'success' ? t('account.passkeys.removed') : explain(data)
        await load()
        emit('changed')
    } finally {
        busy.value = false
    }
}

onMounted(async () => {
    try {
        supported.value = await passkeysSupported()
        await load()
    } finally {
        emit('settled')
    }
})

defineExpose({ load })
</script>

<template>
    <div class="passkeys" data-testid="passkeys">
        <h3>{{ t('account.passkeys.title') }}</h3>
        <p class="form-message">{{ t('account.passkeys.help') }}</p>
        <ul v-if="passkeys.length > 0" class="passkey-list">
            <li v-for="key in passkeys" :key="key.id" data-testid="passkey-item">
                <template v-if="renaming?.id === key.id">
                    <UiInput
                        v-model="renaming.name"
                        class="passkey-name-input"
                        maxlength="64"
                        :aria-label="t('account.passkeys.name')"
                        data-testid="passkey-name-input"
                        @keydown.enter.prevent="saveName"
                    />
                    <UiButton
                        size="sm"
                        :disabled="busy"
                        data-testid="passkey-save"
                        @click="saveName"
                    >
                        {{ t('account.passkeys.save') }}
                    </UiButton>
                </template>
                <template v-else>
                    <span class="passkey-name" data-testid="passkey-name">{{ key.name }}</span>
                    <span class="passkey-meta">
                        {{
                            t('account.passkeys.meta', {
                                created: date(key.createdAt),
                                used: date(key.lastUsedAt),
                            })
                        }}
                        <template v-if="key.backedUp"
                            >· {{ t('account.passkeys.synced') }}</template
                        >
                    </span>
                    <UiButton
                        v-if="!props.inRecovery"
                        size="sm"
                        :disabled="busy"
                        data-testid="passkey-rename"
                        @click="renaming = { id: key.id, name: key.name }"
                    >
                        {{ t('account.passkeys.rename') }}
                    </UiButton>
                    <UiButton
                        v-if="!props.inRecovery || props.recoveryReplaced"
                        variant="danger"
                        size="sm"
                        :disabled="busy"
                        data-testid="passkey-remove"
                        @click="removing = key"
                    >
                        {{ t('account.passkeys.remove') }}
                    </UiButton>
                </template>
            </li>
        </ul>
        <p v-else class="form-message" data-testid="passkeys-empty">
            {{ t('account.passkeys.empty') }}
        </p>
        <UiButton
            v-if="supported && pendingRegistration !== null"
            :disabled="busy"
            data-testid="passkey-retry"
            @click="retryRegistration"
        >
            {{ t('account.passkeys.retry') }}
        </UiButton>
        <UiButton
            v-else-if="supported"
            :disabled="busy || (!props.canAdd && passkeys.length === 0)"
            data-testid="passkey-add"
            @click="add"
        >
            {{ t('account.passkeys.add') }}
        </UiButton>
        <p v-if="!supported" class="form-message" data-testid="passkeys-unsupported">
            {{ t('account.passkeys.unsupported') }}
        </p>
        <p v-if="message" class="form-message" role="status" data-testid="passkey-message">
            {{ message }}
        </p>

        <UiConfirmDialog
            v-if="removing !== null"
            :title="t('account.passkeys.removeTitle')"
            :text="t('account.passkeys.removeText', { name: removing.name })"
            :confirm-label="t('account.passkeys.remove')"
            :cancel-label="t('account.reauth.cancel')"
            @confirm="remove"
            @cancel="removing = null"
        />
    </div>
</template>

<style scoped src="./account-sections.css"></style>
<style scoped>
.passkeys {
    margin: var(--space-4) 0;
}

.passkeys h3 {
    margin-bottom: var(--space-2);
    font-size: var(--font-size-md);
}

.passkey-list {
    list-style: none;
    margin: var(--space-3) 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
}

.passkey-list li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
}

.passkey-name {
    font-weight: var(--font-weight-semibold);
}

.passkey-meta {
    color: var(--text-secondary);
    font-size: var(--font-size-sm);
}

.passkey-name-input {
    flex: 1 1 12rem;
}
</style>
