<script setup lang="ts">
// feat-287: the filter form of the audit log. The page owns the filters (v-model) and what the
// user's rights allow; applying and resetting are the page's.
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { AuditAction, AuditGroup, AuditTargetType } from 'shared/audit'
import type { AuditLogFilters } from '@/composables/useAuditLogQuery'

const form = defineModel<AuditLogFilters>({ required: true })
const props = defineProps<{
    groups: readonly AuditGroup[]
    actions: readonly AuditAction[]
    targetTypes: readonly AuditTargetType[]
    loading: boolean
}>()
const emit = defineEmits<{ apply: []; reset: [] }>()

const { t } = useI18n()
const actionKey = (action: string): string => action.replace(/\./g, '_')
const groupLabel = (group: string): string => t(`auditLog.groups.${group.replace(/-/g, '_')}`)
const targetTypeLabel = (type: string): string => t(`auditLog.targetTypes.${type}`)
const actionOptions = computed(() =>
    props.actions.map((action) => ({
        value: action,
        label: t(`auditLog.actions.${actionKey(action)}`),
    })),
)
</script>

<template>
    <form class="audit-filters" data-testid="audit-filters" @submit.prevent="emit('apply')">
        <label>
            <span>{{ t('auditLog.filters.action') }}</span>
            <select v-model="form.action" name="action" multiple size="4">
                <option v-for="option in actionOptions" :key="option.value" :value="option.value">
                    {{ option.label }}
                </option>
            </select>
        </label>
        <label>
            <span>{{ t('auditLog.filters.group') }}</span>
            <select v-model="form.group" name="group">
                <option value="">{{ t('auditLog.filters.anyGroup') }}</option>
                <option v-for="group in groups" :key="group" :value="group">
                    {{ groupLabel(group) }}
                </option>
            </select>
        </label>
        <label>
            <span>{{ t('auditLog.filters.targetType') }}</span>
            <select v-model="form.targetType" name="targetType">
                <option value="">{{ t('auditLog.filters.anyTargetType') }}</option>
                <option v-for="type in targetTypes" :key="type" :value="type">
                    {{ targetTypeLabel(type) }}
                </option>
            </select>
        </label>
        <label>
            <span>{{ t('auditLog.filters.targetId') }}</span>
            <input v-model="form.targetId" name="targetId" type="text" />
        </label>
        <label>
            <span>{{ t('auditLog.filters.targetUserId') }}</span>
            <input
                v-model="form.targetUserId"
                name="targetUserId"
                type="text"
                inputmode="numeric"
            />
        </label>
        <label>
            <span>{{ t('auditLog.filters.actorUserId') }}</span>
            <input v-model="form.actorUserId" name="actorUserId" type="text" inputmode="numeric" />
        </label>
        <label>
            <span>{{ t('auditLog.filters.requestId') }}</span>
            <input v-model="form.requestId" name="requestId" type="text" />
        </label>
        <label>
            <span>{{ t('auditLog.filters.from') }}</span>
            <input v-model="form.from" name="from" type="datetime-local" step="1" />
        </label>
        <label>
            <span>{{ t('auditLog.filters.to') }}</span>
            <input v-model="form.to" name="to" type="datetime-local" step="1" />
        </label>
        <div class="audit-filters__actions">
            <button type="submit" class="btn btn--primary" :disabled="loading">
                {{ t('auditLog.filters.apply') }}
            </button>
            <button type="button" class="btn" @click="emit('reset')">
                {{ t('auditLog.filters.reset') }}
            </button>
        </div>
    </form>
</template>

<style scoped>
.audit-filters {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
    gap: 12px;
    margin-bottom: 20px;
    font-size: 0.8125rem;
}

.audit-filters label {
    display: flex;
    flex-direction: column;
    gap: 4px;
    color: var(--text-secondary);
}

.audit-filters input,
.audit-filters select {
    padding: 6px 8px;
    border: 1px solid var(--border-color);
    border-radius: 6px;
    background: var(--bg-primary);
    color: var(--text-primary);
    font-size: 0.875rem;
}

.audit-filters__actions {
    display: flex;
    gap: 8px;
    align-items: flex-end;
}

.btn {
    appearance: none;
    border: 1px solid var(--border-color);
    background: transparent;
    color: var(--text-primary);
    border-radius: 8px;
    padding: 7px 12px;
    font-size: 0.8125rem;
    cursor: pointer;
}

.btn--primary {
    border-color: var(--accent-color);
    background: var(--accent-color);
    color: var(--on-accent);
}
</style>
