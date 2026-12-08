import { LlmTextUsageQuerySchema } from 'shared/schemas'
import * as ResponseSchemas from 'shared/responses'
import { adminContracts } from 'shared/contracts'
import { contractSchemas } from '#app/routing/contract-registry.js'

// The retained LLM usage only: the other admin contracts are routes of app/features/admin, which
// name their schemas next to the route.
export const adminSchemas = contractSchemas(
    { textUsage: adminContracts.textUsage, usageStats: adminContracts.usageStats },
    {
        textUsage: {
            query: LlmTextUsageQuerySchema,
            response: ResponseSchemas.GetTextUsageResponseSchema,
        },
        usageStats: { response: ResponseSchemas.GetUsageStatsResponseSchema },
    },
)
