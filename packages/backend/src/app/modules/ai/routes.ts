import type { HttpRouteList } from '#app/http/kernel.js'
import { llmUsageRoutes } from '#app/features/llm-usage/routes.js'
import { promptRoutes } from '#app/features/prompts/routes.js'

// The HTTP routes of the `ai` module, in table order: the entry of the `routes` slot of
// app/http/http-routes.ts.
export const aiModuleRoutes: HttpRouteList = [promptRoutes, llmUsageRoutes]
