import { promptService } from '#app/features/prompts/index.js'

// What the `ai` module does at startup, before the server listens: the entry of the `startup`
// slot of src/index.ts. The prompts are read into memory once (documentation/backend/ai.md).
export async function aiModuleStartup(): Promise<void> {
    await promptService.load()
}
