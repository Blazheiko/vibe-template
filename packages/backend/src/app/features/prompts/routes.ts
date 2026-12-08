import { PromptTestInputSchema, PromptUpdateInputSchema } from 'shared/schemas'
import {
    PromptGetByTypeResponseSchema,
    PromptGetListResponseSchema,
    PromptTestResponseSchema,
    PromptUpdateResponseSchema,
} from 'shared/responses'
import { promptContracts } from 'shared/contracts'

import { authenticatedGroup, defineAuthenticatedRoute } from '#app/routing/contract-route.js'
import { PROMPT_MAX_BODY_BYTES } from '#app/services/shared/upload-limits.js'
import PromptController from './prompt-controller.js'

// The Support AI prompts, for a user with prompts.manage: each route names its contract and its
// schemas here (docs/adr/0005-route-contracts.md, "Схеми біля маршруту").
export const promptRoutes = authenticatedGroup({
    group: [
        defineAuthenticatedRoute({
            contract: promptContracts.list,
            schemas: { response: PromptGetListResponseSchema },
            handler: PromptController.list,
            description: 'List retained Support AI prompts',
        }),
        defineAuthenticatedRoute({
            contract: promptContracts.get,
            schemas: { response: PromptGetByTypeResponseSchema },
            handler: PromptController.getByType,
            description: 'Get a retained Support AI prompt by type',
        }),
        defineAuthenticatedRoute({
            contract: promptContracts.update,
            schemas: { body: PromptUpdateInputSchema, response: PromptUpdateResponseSchema },
            handler: PromptController.update,
            maxBodySize: PROMPT_MAX_BODY_BYTES,
            description: 'Update a retained Support AI prompt by type',
        }),
        defineAuthenticatedRoute({
            contract: promptContracts.test,
            schemas: { body: PromptTestInputSchema, response: PromptTestResponseSchema },
            handler: PromptController.testPrompt,
            description: 'Test a retained Support AI prompt with a user message',
        }),
    ],
    description: 'Support AI prompt management routes',
    middlewares: ['session_web', 'csrf_guard'],
    permissions: ['prompts.manage'],
    prefix: 'prompts',
})
