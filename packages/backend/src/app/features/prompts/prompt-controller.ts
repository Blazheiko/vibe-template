import { Result } from 'better-result'
import type { UserId } from '#app/domain/ids.js'
import type { HttpContext } from '#vendor/types/types.js'
import type { ParamsOf } from '#app/routing/contract-registry.js'
import type { promptContracts } from 'shared/contracts'
import { mapControllerError } from '#app/controllers/shared/controller-error.js'
import { auditActorFrom } from '#app/controllers/shared/audit-actor.js'
import { getTypedPayload } from '#vendor/utils/validation/get-typed-payload.js'
import { isPromptType, promptService, type PromptUpdate } from './prompt-service.js'
import { promptTestService } from './prompt-test-service.js'
import { badRequest, notFound } from '#app/services/shared/errors.js'
import type { PromptTestInput, PromptUpdateInput } from 'shared/schemas'
import type {
    PromptGetListResponse,
    PromptGetByTypeResponse,
    PromptUpdateResponse,
    PromptTestResponse,
} from 'shared'

export default {
    list: (_context: HttpContext, _userId: UserId): PromptGetListResponse => {
        return {
            status: 'success',
            data: promptService.views(),
        }
    },

    getByType: (
        context: HttpContext<unknown, null, ParamsOf<typeof promptContracts.get>>,
        _userId: UserId,
    ): PromptGetByTypeResponse => {
        const { type } = context.httpData.params
        if (!isPromptType(type)) {
            return mapControllerError(context, badRequest(`Unknown prompt type: ${type}`))
        }
        const prompt = promptService.view(type)
        if (prompt === undefined) {
            return mapControllerError(context, notFound('Prompt', 'Prompt not found'))
        }
        return { status: 'success', data: prompt }
    },

    testPrompt: async (
        context: HttpContext<PromptTestInput, null, ParamsOf<typeof promptContracts.test>>,
        userId: UserId,
    ): Promise<PromptTestResponse> => {
        const { type } = context.httpData.params
        if (!isPromptType(type)) {
            return mapControllerError(context, badRequest(`Unknown prompt type: ${type}`))
        }

        const prompt = promptService.get(type)
        if (prompt === undefined) {
            return mapControllerError(context, notFound('Prompt', 'Prompt not found'))
        }

        const { message } = getTypedPayload(context)

        // context.signal: a client that went away cancels the provider call.
        const result = await promptTestService.run(prompt.content, message, context.signal, {
            userId,
            llmSystemPromptId: prompt.id,
        })
        if (Result.isError(result)) {
            return mapControllerError(context, result.error)
        }
        return { status: 'success', result: result.value }
    },

    update: async (
        context: HttpContext<PromptUpdateInput, null, ParamsOf<typeof promptContracts.update>>,
        _userId: UserId,
    ): Promise<PromptUpdateResponse> => {
        const { type } = context.httpData.params
        if (!isPromptType(type)) {
            return mapControllerError(context, badRequest(`Unknown prompt type: ${type}`))
        }

        const payload = getTypedPayload(context)
        const updateData: PromptUpdate = {}

        if (payload.content !== undefined) updateData.content = payload.content
        if ('model' in payload) updateData.model = payload.model ?? null
        if ('temperature' in payload) updateData.temperature = payload.temperature ?? null
        if ('maxTokens' in payload) updateData.maxTokens = payload.maxTokens ?? null

        if (Object.keys(updateData).length === 0) {
            return mapControllerError(context, badRequest('Nothing to update'))
        }

        const ok = await promptService.update(type, updateData, auditActorFrom(context))
        if (!ok) {
            return mapControllerError(
                context,
                notFound('Prompt', 'Prompt not found or not updated'),
            )
        }
        return { status: 'success' }
    },
}
