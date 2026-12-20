import appConfig from '#config/app.js'
import aiConfig from '#config/ai.js'

// The configuration checks of the `ai` module: an entry of the `config` slot of
// app/start/validate-runtime-config.ts. Returns every problem the server must not start with.
export function aiModuleConfigCheck(): string[] {
    const problems: string[] = []
    if (aiConfig.configError !== null) {
        problems.push(`Invalid AI configuration: ${aiConfig.configError}`)
    }

    if (appConfig.isProductionLike && aiConfig.supportDailyTokenBudget === 0) {
        problems.push(
            'AI_SUPPORT_DAILY_TOKEN_BUDGET=0 switches the LLM budget off, which is forbidden in production-like environments',
        )
    }
    return problems
}
