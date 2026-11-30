<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { AuditEvent } from 'shared/responses'
import { useDateFormat } from '@/composables/useDateFormat'
import { useAuditLogQuery } from '@/composables/useAuditLogQuery'
import AuditLogFilters from '@/components/admin/AuditLogFilters.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiPageHeader from '@/components/ui/UiPageHeader.vue'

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
    <div class="admin-page audit-log">
        <UiPageHeader :title="t('auditLog.title')" :subtitle="t('auditLog.subtitle')" />

        <AuditLogFilters
            v-model="form"
            :groups="visibleGroups"
            :actions="visibleActions"
            :target-types="visibleTargetTypes"
            :loading="loading"
            @apply="apply"
            @reset="reset"
        />

        <div v-if="loading" class="admin-page__state" data-testid="audit-loading">
            {{ t('auditLog.states.loading') }}
        </div>
        <div
            v-else-if="error !== null && items.length === 0"
            class="admin-page__state audit-log__error"
            data-testid="audit-error"
        >
            {{ error }}
        </div>
        <div v-else-if="items.length === 0" class="admin-page__state" data-testid="audit-empty">
            {{ t('auditLog.states.empty') }}
        </div>

        <div v-else class="table-wrap">
            <table class="admin-table">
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
                            class="admin-table__row"
                            data-testid="audit-row"
                            :aria-expanded="expanded === event.id"
                            @click="toggle(event.id)"
                        >
                            <td class="cell-nowrap">{{ formatDateTime(event.occurredAt) }}</td>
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
                                <UiButton
                                    v-if="event.requestId !== null"
                                    size="sm"
                                    @click.stop="copyRequestId(event.requestId)"
                                >
                                    {{
                                        copied === event.requestId
                                            ? t('auditLog.details.copied')
                                            : t('auditLog.details.copy')
                                    }}
                                </UiButton>
                            </td>
                        </tr>
                    </template>
                </tbody>
            </table>

            <div v-if="error !== null" class="admin-page__state audit-log__error audit-log__inline">
                {{ error }}
            </div>

            <div v-if="nextCursor !== null" class="load-more-wrap">
                <UiButton
                    variant="primary"
                    data-testid="audit-load-more"
                    :loading="loadingMore"
                    @click="load(false)"
                >
                    {{
                        loadingMore
                            ? t('auditLog.states.loadingMore')
                            : t('auditLog.states.loadMore')
                    }}
                </UiButton>
            </div>
        </div>
    </div>
</template>

<style scoped>
/* feat-301 (story 62): the page column, the table card and the cells are in assets/admin.css. */
.audit-log__error {
    color: var(--danger-text);
}

.audit-log__inline {
    padding: var(--space-3) var(--space-4) 0;
}

.audit-log__muted {
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--font-size-base);
}

.cell-nowrap {
    white-space: nowrap;
}

.cell-mono {
    font-size: var(--font-size-sm);
    word-break: break-all;
}

.audit-table__details > td {
    background-color: var(--surface-0);
}

.changes-table {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--font-size-base);
}

.changes-table th,
.changes-table td {
    padding: var(--space-2) var(--space-3);
    border-bottom: 1px solid var(--border-subtle);
    text-align: left;
    vertical-align: top;
}

.changes-table th {
    color: var(--text-secondary);
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
}

.metadata {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: var(--space-1) var(--space-3);
    margin: var(--space-3) 0;
    font-size: var(--font-size-sm);
}

.metadata dt {
    color: var(--text-secondary);
}

.metadata dd {
    margin: 0;
}
</style>
