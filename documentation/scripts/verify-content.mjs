// Checks that what the pages name exists in the repository: make targets, pnpm scripts, repository
// paths in backticks, @include regions and GitHub links to the template code
// (scripts/verify/content.mjs). Reads the Markdown sources only, so it needs no build.
// Usage: node scripts/verify-content.mjs   (part of `pnpm docs:verify`)

import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isGeneratedProject } from './verify/code-links.mjs'
import { verifyContent } from './verify/content.mjs'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

// The template address comes from scripts/new-project.mjs, which a generated project does not
// have; there the links lead into the template and are checked in the template only.
const repository = isGeneratedProject(REPO)
    ? undefined
    : (await import('../../scripts/new-project.mjs')).TEMPLATE_REPOSITORY

const problems = verifyContent(REPO, { repository })
if (problems.length > 0) {
    console.error(`verify-content: ${problems.length} problem(s)\n`)
    for (const problem of problems) console.error(`  ✖ ${problem}`)
    console.error(
        '\nFix the page, or the target, script, path or region it names ' +
            '(documentation/en/guide/workflow.md, "Checking the content").',
    )
    process.exit(1)
}
console.log('verify-content: all checks passed')
