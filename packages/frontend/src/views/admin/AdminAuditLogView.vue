<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { AuditEvent } from 'shared/responses'
import { useDateFormat } from '@/composables/useDateFormat'
import { useAuditLogQuery } from '@/composables/useAuditLogQuery'
import AuditLogFilters from '@/components/admin/AuditLogFilters.vue'

const { t } = useI18n()
const { formatDateTime } = useDateFormat()
const expanded = ref<string | null>(null)
const copied = ref<string | null>(null)

// feat-287: the filters, the query string and the pages are useAuditLogQuery's.
const {
    visibleGroups,
    visibleActions,
    visibleTargetTypes,
    form,
    items,
    nextCursor,
    loading,
    loadingMore,
    error,
    load,
    apply,
    reset,
} = useAuditLogQuery(() => {
    expanded.value = null
})

const actionKey = (action: string): string => action.replace(/\./g, '_')
const actionLabel = (action: string): string => t(`auditLog.actions.${actionKey(action)}`)
const targetTypeLabel = (type: string): string => t(`auditLog.targetTypes.${type}`)

function actorLabel(event: AuditEvent): string {
    const { actor } = event
    if (actor.kind === 'proof_holder') {
        const proof = actor.proof === null ? '' : `: ${t(`auditLog.proofs.${actor.proof}`)}`
        return `${t('auditLog.actor.withoutSignIn')}${proof}`
    }
    if (actor.kind === 'system') {
        return actor.source === null
            ? t('auditLog.actor.system')
            : `${t('auditLog.actor.system')} (${actor.source})`
    }
    if (actor.deleted) return t('auditLog.actor.deleted', { id: actor.userId ?? '' })
    return actor.name ?? t('auditLog.actor.user', { id: actor.userId ?? '' })
}

function targetLabel(event: AuditEvent): string {
    const base = `${targetTypeLabel(event.target.type)} #${event.target.id}`
    const user = event.targetUser
    if (user === null || event.target.type !== 'user') return base
    if (user.deleted) return `${base} (${t('auditLog.actor.deleted', { id: user.id })})`
    return user.name === null ? base : `${base} (${user.name})`
}

type Plain = string | number | boolean | null | undefined

const shown = (value: Plain): string =>
    value === null || value === undefined ? '—' : String(value)

interface ChangeRow {
    field: string
    from: string
    to: string
}

function changeRows(event: AuditEvent): ChangeRow[] {
    const changes = event.changes
    if (changes === null) return []
    const rows: ChangeRow[] = []
    for (const [field, value] of Object.entries(changes)) {
        if ('changed' in value) {
            const fingerprint = value
            const side = (hash: string | null, chars: number | null): string =>
                hash === null
                    ? '—'
                    : `${hash.slice(0, 12)}… · ${t('auditLog.details.chars', { count: chars ?? 0 })}`
            rows.push({
                field: `content (${t(fingerprint.changed ? 'auditLog.details.changed' : 'auditLog.details.unchanged')})`,
                from: side(fingerprint.sha256Before, fingerprint.charsBefore),
                to: side(fingerprint.sha256After, fingerprint.charsAfter),
            })
            continue
        }
        rows.push({ field, from: shown(value.from), to: shown(value.to) })
    }
    return rows
}

const metadataRows = (event: AuditEvent): [string, string][] =>
    event.metadata === null
        ? []
        : Object.entries(event.metadata).map(([key, value]) => [
              key,
              Array.isArray(value) ? value.join(', ') : shown(value),
          ])

function toggle(id: string): void {
    expanded.value = expanded.value === id ? null : id
}

async function copyRequestId(requestId: string): Promise<void> {
    try {
        await navigator.clipboard.writeText(requestId)
        copied.value = requestId
    } catch {
        copied.value = null
    }
}
</script>

<template>
    <div class="audit-log">
        <div class="audit-log__header">
            <div>
                <h1 class="audit-log__title">{{ t('auditLog.title') }}</h1>
                <p class="audit-log__subtitle">{{ t('auditLog.subtitle') }}</p>
            </div>
        </div>

        <AuditLogFilters
            v-model="form"
            :groups="visibleGroups"
            :actions="visibleActions"
            :target-types="visibleTargetTypes"
            :loading="loading"
            @apply="apply"
            @reset="reset"
        />

        <div v-if="loading" class="audit-log__state" data-testid="audit-loading">
            {{ t('auditLog.states.loading') }}
        </div>
        <div
            v-else-if="error !== null && items.length === 0"
            class="audit-log__state audit-log__state--error"
            data-testid="audit-error"
        >
            {{ error }}
        </div>
        <div v-else-if="items.length === 0" class="audit-log__state" data-testid="audit-empty">
            {{ t('auditLog.states.empty') }}
        </div>

        <div v-else class="table-wrap">
            <table class="audit-table">
                <thead>
                    <tr>
                        <th>{{ t('auditLog.columns.time') }}</th>
                        <th>{{ t('auditLog.columns.actor') }}</th>
                        <th>{{ t('auditLog.columns.action') }}</th>
                        <th>{{ t('auditLog.columns.target') }}</th>
                        <th>{{ t('auditLog.columns.requestId') }}</th>
                    </tr>
                </thead>
                <tbody>
                    <template v-for="event in items" :key="event.id">
                        <tr
                            class="audit-table__row"
                            data-testid="audit-row"
                            :aria-expanded="expanded === event.id"
                            @click="toggle(event.id)"
                        >
                            <td class="cell-time">{{ formatDateTime(event.occurredAt) }}</td>
                            <td data-testid="audit-actor">{{ actorLabel(event) }}</td>
                            <td>{{ actionLabel(event.action) }}</td>
                            <td>{{ targetLabel(event) }}</td>
                            <td class="cell-mono">{{ event.requestId ?? '—' }}</td>
                        </tr>
                        <tr v-if="expanded === event.id" class="audit-table__details">
                            <td colspan="5" data-testid="audit-details">
                                <table v-if="changeRows(event).length > 0" class="changes-table">
                                    <thead>
                                        <tr>
                                            <th>{{ t('auditLog.details.field') }}</th>
                                            <th>{{ t('auditLog.details.from') }}</th>
                                            <th>{{ t('auditLog.details.to') }}</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        <tr v-for="row in changeRows(event)" :key="row.field">
                                            <td>{{ row.field }}</td>
                                            <td class="cell-mono">{{ row.from }}</td>
                                            <td class="cell-mono">{{ row.to }}</td>
                                        </tr>
                                    </tbody>
                                </table>
                                <p v-else class="audit-log__muted">
                                    {{ t('auditLog.details.noChanges') }}
                                </p>
                                <dl v-if="metadataRows(event).length > 0" class="metadata">
                                    <template
                                        v-for="[key, value] in metadataRows(event)"
                                        :key="key"
                                    >
                                        <dt>{{ key }}</dt>
                                        <dd>{{ value }}</dd>
                                    </template>
                                </dl>
                                <button
                                    v-if="event.requestId !== null"
                                    type="button"
                                    class="btn"
                                    @click.stop="copyRequestId(event.requestId)"
                                >
                                    {{
                                        copied === event.requestId
                                            ? t('auditLog.details.copied')
                                            : t('auditLog.details.copy')
                                    }}
                                </button>
                            </td>
                        </tr>
                    </template>
                </tbody>
            </table>

            <div v-if="error !== null" class="audit-log__state audit-log__state--error">
                {{ error }}
            </div>

            <div v-if="nextCursor !== null" class="load-more-wrap">
                <button
                    class="load-more-btn"
                    type="button"
                    data-testid="audit-load-more"
                    :disabled="loadingMore"
                    @click="load(false)"
                >
                    {{
                        loadingMore
                            ? t('auditLog.states.loadingMore')
                            : t('auditLog.states.loadMore')
                    }}
                </button>
            </div>
        </div>
    </div>
</template>

<style scoped>
.audit-log {
    padding: 24px;
    color: var(--text-primary);
}

.audit-log__header {
    margin-bottom: 20px;
}

.audit-log__title {
    font-size: 1.125rem;
    font-weight: 600;
    margin: 0;
}

.audit-log__subtitle,
.audit-log__muted {
    margin: 6px 0 0;
    color: var(--text-secondary);
    font-size: 0.875rem;
}

.audit-log__state {
    color: var(--text-secondary);
    font-size: 0.875rem;
}

.audit-log__state--error {
    color: var(--danger-color, #c0392b);
}

.table-wrap {
    overflow-x: auto;
}

.audit-table,
.changes-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.875rem;
}

.audit-table th,
.audit-table td,
.changes-table th,
.changes-table td {
    padding: 8px 10px;
    border-bottom: 1px solid var(--border-color);
    text-align: left;
    vertical-align: top;
}

.audit-table th,
.changes-table th {
    font-weight: 600;
    color: var(--text-secondary);
    font-size: 0.8125rem;
}

.audit-table__row {
    cursor: pointer;
}

.audit-table__row:hover {
    background: color-mix(in srgb, var(--accent-color) 6%, transparent);
}

.audit-table__details > td {
    background: color-mix(in srgb, var(--accent-color) 3%, transparent);
}

.cell-time {
    white-space: nowrap;
}

.cell-mono {
    font-family: ui-monospace, monospace;
    font-size: 0.8125rem;
    word-break: break-all;
}

.metadata {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 4px 12px;
    margin: 12px 0;
    font-size: 0.8125rem;
}

.metadata dt {
    color: var(--text-secondary);
}

.metadata dd {
    margin: 0;
}

.load-more-wrap {
    display: flex;
    justify-content: center;
    margin-top: 20px;
}

.load-more-btn {
    appearance: none;
    border: 1px solid var(--accent-color);
    background: var(--accent-color);
    color: white;
    border-radius: 8px;
    padding: 8px 14px;
    font-size: 0.875rem;
    cursor: pointer;
}

.load-more-btn:disabled {
    opacity: 0.6;
    cursor: not-allowed;
}

@media (max-width: 900px) {
    .audit-log {
        padding: 16px;
    }
}
</style>
