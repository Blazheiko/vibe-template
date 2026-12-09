import aiConfig from '#config/ai.js'
import supportConfig from '#config/support.js'
import { tokensOfText } from '#app/services/ai/usage/token-estimate.js'

// What a support answer is expected to cost, per paid call (ADR 0003). The reservation is
// this estimate; the settlement replaces it with what the provider reported.

/** The paid calls of one answer, in the order they run. */
export const BUDGET_CALLS = {
    translation: 'translation',
    embedding: 'embedding',
    chat: 'chat',
} as const

// Shared with the usage audit.
export { reportedTokens, tokensOfText } from '#app/services/ai/usage/token-estimate.js'

/** The prompts whose output limit an estimate reads. */
export type BudgetPrompt = 'SUPPORT_SYSTEM' | 'SUPPORT_FIRST_CHAT' | 'SUPPORT_QUERY_TRANSLATION'

/**
 * The output limit an admin set on a prompt, `null` when none is set. The caller (a service)
 * reads it from the prompts; this module stays a pure helper (layering.spec.ts).
 */
export type ConfiguredMaxTokens = (type: BudgetPrompt) => number | null

/**
 * The estimate of an answer to `message`, or of the greeting (`null`: one answer, no
 * message). The answer carries an allowance for what is unknown at admission: the system
 * prompt, the knowledge-base context and the chat history. An output limit falls back to the
 * default generation settings when `configuredMaxTokens` gives `null`.
 */
export function estimateSupportParts(
    message: string | null,
    configuredMaxTokens: ConfiguredMaxTokens,
): Record<string, number> {
    const maxTokensOf = (type: BudgetPrompt): number =>
        configuredMaxTokens(type) ?? supportConfig.defaultGeneration[type].maxTokens
    const allowance = aiConfig.supportPromptAllowanceTokens
    if (message === null) {
        return { [BUDGET_CALLS.chat]: allowance + maxTokensOf('SUPPORT_FIRST_CHAT') }
    }

    const messageTokens = tokensOfText(message)
    return {
        [BUDGET_CALLS.translation]: messageTokens + maxTokensOf('SUPPORT_QUERY_TRANSLATION'),
        [BUDGET_CALLS.embedding]: messageTokens,
        [BUDGET_CALLS.chat]: allowance + messageTokens + maxTokensOf('SUPPORT_SYSTEM'),
    }
}
