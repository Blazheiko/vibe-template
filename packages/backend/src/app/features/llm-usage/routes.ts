import { LlmTextUsageQuerySchema } from 'shared/schemas'
import { GetTextUsageResponseSchema, GetUsageStatsResponseSchema } from 'shared/responses'
import { adminContracts } from 'shared/contracts'

import { authenticatedGroup, defineAuthenticatedRoute } from '#app/routing/contract-route.js'
import LlmUsageController from './llm-usage-controller.js'

// The retained LLM usage log, for a user with ai_usage.read: each route names its contract and its
// schemas here (docs/adr/0005-route-contracts.md, "Схеми біля маршруту").
export const llmUsageRoutes = authenticatedGroup({
    group: [
        defineAuthenticatedRoute({
            contract: adminContracts.textUsage,
            schemas: { query: LlmTextUsageQuerySchema, response: GetTextUsageResponseSchema },
            handler: LlmUsageController.getTextUsage,
            description: 'Get retained Support AI text token usage (admin)',
        }),
        defineAuthenticatedRoute({
            contract: adminContracts.usageStats,
            schemas: { response: GetUsageStatsResponseSchema },
            handler: LlmUsageController.getStats,
            description: 'Get retained Support AI usage aggregate stats (admin)',
        }),
    ],
    description: 'Admin retained LLM usage',
    middlewares: ['session_web', 'csrf_guard'],
    permissions: ['ai_usage.read'],
    prefix: 'admin',
})
