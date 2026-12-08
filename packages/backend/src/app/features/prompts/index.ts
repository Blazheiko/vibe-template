// The Support AI prompts (docs/plan/template-simplification-plan.md, Ф3): the public surface of
// the feature. Support reads the prompts through promptService; the startup loads them. The routes
// reach http-routes.ts through routes.ts (layering.spec.ts).

export { promptService, type PromptType, type PromptUpdate } from './prompt-service.js'
