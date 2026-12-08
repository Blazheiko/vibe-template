import { Result } from 'better-result'
import { SupportArticleId, type UserId } from '#app/domain/ids.js'
import type { HttpContext } from '#vendor/types/types.js'
import type { ParamsOf } from '#app/routing/contract-registry.js'
import type { knowledgeBaseContracts } from 'shared/contracts'
import type {
    SupportKnowledgeBaseDeleteResponse,
    SupportKnowledgeBaseInitResponse,
    SupportKnowledgeBaseItemResponse,
    SupportKnowledgeBaseListResponse,
    SupportKnowledgeBaseReindexResponse,
} from 'shared/responses'
import type {
    AdminKnowledgeBaseListQuery,
    EmptyFormInput,
    SupportKnowledgeBaseCreateInput,
    SupportKnowledgeBaseUpdateInput,
} from 'shared/schemas'
import { getTypedPayload } from '#vendor/utils/validation/get-typed-payload.js'
import { mapControllerError, respond } from '#app/controllers/shared/controller-error.js'
import { badRequest, conflict } from '#app/services/shared/errors.js'
import { auditActorFrom } from '#app/controllers/shared/audit-actor.js'
import { knowledgeBaseService } from './knowledge-base-service.js'
import { knowledgeBaseInitService } from './knowledge-base-init-service.js'

// Each method reads the `:id` of its own contract: renamed in one, it stops the build.
const parseId = (context: {
    httpData: { params: { readonly id: string } }
}): SupportArticleId | null => SupportArticleId.parse(context.httpData.params.id)

type Kb = typeof knowledgeBaseContracts

export default {
    getAll: async (
        context: HttpContext<unknown, AdminKnowledgeBaseListQuery>,
        _userId: UserId,
    ): Promise<SupportKnowledgeBaseListResponse> => {
        const query = context.httpData.query

        const result = await knowledgeBaseService.getAll({
            ...(query.category !== undefined ? { category: query.category } : {}),
            page: query.page,
            limit: query.limit,
        })
        return respond(context, result, (value) => ({
            status: 'ok',
            data: value.items,
            total: value.total,
        }))
    },

    getById: async (
        context: HttpContext<unknown, null, ParamsOf<Kb['get']>>,
        _userId: UserId,
    ): Promise<SupportKnowledgeBaseItemResponse> => {
        const id = parseId(context)
        if (id === null) return mapControllerError(context, badRequest('Invalid ID'))

        const result = await knowledgeBaseService.getById(id)
        return respond(context, result, (value) => ({ status: 'ok', data: value.item }))
    },

    create: async (
        context: HttpContext<SupportKnowledgeBaseCreateInput>,
        _userId: UserId,
    ): Promise<SupportKnowledgeBaseItemResponse> => {
        const payload = getTypedPayload(context)
        const result = await knowledgeBaseService.create(
            {
                title: payload.title,
                content: payload.content,
                category: payload.category ?? null,
                isActive: payload.isActive ?? true,
            },
            auditActorFrom(context),
        )
        if (Result.isError(result)) {
            return mapControllerError(context, result.error)
        }
        context.responseData.status = 201
        return { status: 'ok', data: result.value.item }
    },

    update: async (
        context: HttpContext<SupportKnowledgeBaseUpdateInput, null, ParamsOf<Kb['update']>>,
        _userId: UserId,
    ): Promise<SupportKnowledgeBaseItemResponse> => {
        const id = parseId(context)
        if (id === null) return mapControllerError(context, badRequest('Invalid ID'))

        const payload = getTypedPayload(context)
        const result = await knowledgeBaseService.update(
            id,
            {
                ...(payload.title !== undefined ? { title: payload.title } : {}),
                ...(payload.content !== undefined ? { content: payload.content } : {}),
                ...(payload.category !== undefined ? { category: payload.category } : {}),
                ...(payload.isActive !== undefined ? { isActive: payload.isActive } : {}),
            },
            auditActorFrom(context),
        )
        return respond(context, result, (value) => ({ status: 'ok', data: value.item }))
    },

    delete: async (
        context: HttpContext<unknown, null, ParamsOf<Kb['remove']>>,
        _userId: UserId,
    ): Promise<SupportKnowledgeBaseDeleteResponse> => {
        const id = parseId(context)
        if (id === null) return mapControllerError(context, badRequest('Invalid ID'))

        const result = await knowledgeBaseService.delete(id, auditActorFrom(context))
        return respond(context, result, () => ({ status: 'ok' }))
    },

    uploadScreenshot: async (
        context: HttpContext<EmptyFormInput, null, ParamsOf<Kb['uploadScreenshot']>>,
        _userId: UserId,
    ): Promise<SupportKnowledgeBaseItemResponse> => {
        const id = parseId(context)
        if (id === null) return mapControllerError(context, badRequest('Invalid ID'))

        const file = context.httpData.files?.get('screenshot')
        const result = await knowledgeBaseService.uploadScreenshot(
            id,
            file,
            auditActorFrom(context),
        )
        return respond(context, result, (value) => ({ status: 'ok', data: value.item }))
    },

    deleteScreenshot: async (
        context: HttpContext<unknown, null, ParamsOf<Kb['removeScreenshot']>>,
        _userId: UserId,
    ): Promise<SupportKnowledgeBaseItemResponse> => {
        const id = parseId(context)
        if (id === null) return mapControllerError(context, badRequest('Invalid ID'))

        const result = await knowledgeBaseService.deleteScreenshot(id, auditActorFrom(context))
        return respond(context, result, (value) => ({ status: 'ok', data: value.item }))
    },

    reindex: async (
        context: HttpContext<EmptyFormInput, null, ParamsOf<Kb['reindex']>>,
        _userId: UserId,
    ): Promise<SupportKnowledgeBaseReindexResponse> => {
        const id = parseId(context)
        if (id === null) return mapControllerError(context, badRequest('Invalid ID'))

        const result = await knowledgeBaseService.reindexArticle(id)
        return respond(context, result, (value) => ({ status: 'ok', indexed: value.indexed }))
    },

    reindexAll: async (
        context: HttpContext<EmptyFormInput>,
        _userId: UserId,
    ): Promise<SupportKnowledgeBaseReindexResponse> => {
        const result = await knowledgeBaseService.reindexAll()
        return respond(context, result, (value) => ({
            status: 'ok',
            indexed: value.indexed,
            // The articles of a batch the provider refused; the others were indexed.
            ...(value.failed.length > 0 ? { failed: value.failed } : {}),
        }))
    },

    startInit: async (
        context: HttpContext<EmptyFormInput>,
        _userId: UserId,
    ): Promise<SupportKnowledgeBaseInitResponse> => {
        const result = await knowledgeBaseInitService.start()
        if (!result.ok) {
            const error = mapControllerError(
                context,
                result.errorCode === 'ALREADY_RUNNING'
                    ? conflict(result.message)
                    : badRequest(result.message),
            )
            return {
                ...error,
                data: result.status,
            }
        }

        context.responseData.status = 202
        return { status: 'ok', data: result.status }
    },

    getInitStatus: (_context: HttpContext, _userId: UserId): SupportKnowledgeBaseInitResponse => {
        return {
            status: 'ok',
            data: knowledgeBaseInitService.getStatus(),
        }
    },
}
