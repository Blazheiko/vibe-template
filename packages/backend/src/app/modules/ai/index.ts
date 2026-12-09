// The public entry of the `ai` module (docs/plan/template-simplification-f4-tasks.md, feat-398):
// what another module may import from it. `support` reads its prompts, calls its adapters and
// records and budgets its usage only through these names (module boundary in layering.spec.ts).
// The base code reaches the module only from its assembly points, through the entry of each slot
// (routes.ts, jobs.ts, startup.ts, config.ts, seed.ts), never through this file.

export { promptService, type PromptType } from '#app/features/prompts/index.js'
export { getTextAdapterForModel } from '#app/services/ai/ai-provider.js'
export { aiAbortKind } from '#app/services/ai/ai-request-signal.js'
export { openaiEmbeddingAdapter } from '#app/services/ai/adapters/openai-embedding-adapter.js'
export type { TextUsageCompleteHandler, TokenUsage } from '#app/services/ai/types.js'
export { llmUsageService } from '#app/services/ai/usage/llm-usage-service.js'
export {
    reserveDailyTokens,
    type TokenReservation,
} from '#app/services/ai/usage/llm-budget-service.js'
export { reportedTokens, tokensOfText } from '#app/services/ai/usage/token-estimate.js'
export { default as aiConfig } from '#config/ai.js'
