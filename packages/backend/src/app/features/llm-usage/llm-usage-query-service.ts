import { llmUsageRepository } from '#app/modules/ai/usage/llm-usage-repository.js'
import type {
    LlmTextUsageRow,
    TextFilter,
    TextStatRow,
} from '#app/modules/ai/usage/llm-usage-repository.js'

export type { TextFilter }

// What the admin reads of the LLM usage log: a page of rows and the aggregate per model and
// feature. The log is written by llmUsageService (services/ai/usage), which every AI caller uses.
export const llmUsageQueryService = {
    async getTextUsage(opts: {
        limit: number
        offset: number
        filter?: TextFilter
    }): Promise<{ rows: LlmTextUsageRow[]; total: number }> {
        const filter = opts.filter ?? {}
        const [rows, total] = await Promise.all([
            llmUsageRepository.findText({ limit: opts.limit, offset: opts.offset, ...filter }),
            llmUsageRepository.countText(filter),
        ])
        return { rows, total }
    },

    async getStats(): Promise<{ text: TextStatRow[] }> {
        const text = await llmUsageRepository.getTextStats()
        return { text }
    },
}
