import appConfig from '#config/app.js'
import aiConfig from '#config/ai.js'

// The configuration checks of the `ai` module: the entry of the `config` slot of
// app/start/validate-runtime-config.ts. Throws on a configuration the server must not start with.
export function aiModuleConfigCheck(): void {
    if (aiConfig.configError !== null) {
        throw new Error(`Invalid AI configuration: ${aiConfig.configError}`)
    }

    if (appConfig.isProductionLike && aiConfig.supportDailyTokenBudget === 0) {
        throw new Error(
            'AI_SUPPORT_DAILY_TOKEN_BUDGET=0 switches the LLM budget off, which is forbidden in production-like environments',
        )
    }
}
