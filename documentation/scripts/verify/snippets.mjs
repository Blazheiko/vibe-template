import { fencedBlocksOf } from '../../../scripts/verify-skills.mjs'

// A code block copied by hand from a repository file is marked with the file it copies, above its
// opening fence (blank lines between them, as Prettier writes them, are allowed):
//
//     <!-- snippet: packages/backend/src/app/features/support/support-ws-controller.ts -->
//     ```ts
//     …
//     ```
//
// `pnpm docs:verify` then requires every non-empty line of the block, compared without
// indentation, in that file, in the same order. An elision line (`…`, `// …`, `/* … */`) is
// skipped, and so is a first line that is a comment naming the file (`// features/x/x-service.ts`,
// the end of the marker's path); a `…` inside a line stands for any text (`defineRoutes([ … ])`).
// Anything else that the file does not hold, a comment written for the page included, fails: an
// explanation goes in the prose around the block. One marker names one file; a block that shows two files is two blocks.
// Code that `@include` can show (a file of the base profile) is included instead of copied.

const MARKER = /^\s*<!--\s*snippet:\s*(\S+)\s*-->\s*$/
/** A line that only says "code left out here". */
const ELISION = /^(?:\/\/\s*|#\s*|\/\*\s*|<!--\s*)?(?:…|\.\.\.)(?:\s*\*\/|\s*-->)?$/

/**
 * The snippet markers of a page: `{ path, line, block }`, where `block` is the fenced block that
 * opens after the marker with only blank lines between (from fencedBlocksOf), or null.
 */
export function snippetsOf(text) {
    const blocks = new Map(fencedBlocksOf(text).map((block) => [block.start, block]))
    const lines = text.split('\n')
    const snippets = []
    lines.forEach((line, index) => {
        const marker = MARKER.exec(line)
        if (marker === null) return
        let next = index + 1
        while (next < lines.length && lines[next].trim() === '') next++
        snippets.push({ path: marker[1], line: index + 1, block: blocks.get(next + 1) ?? null })
    })
    return snippets
}

/** Whether `line` is a comment that names `path` or an end of it (`// features/x/x.ts`). */
function namesFile(line, path) {
    const named = /^(?:\/\/|#)\s*(\S+)$/.exec(line)?.[1]
    return named !== undefined && path !== '' && (path === named || path.endsWith(`/${named}`))
}

/** Whether a block line (trimmed, not an elision) matches a source line (trimmed). */
function lineMatches(blockLine, sourceLine) {
    if (!blockLine.includes('…')) return blockLine === sourceLine
    const pattern = blockLine
        .split('…')
        .map((part) => part.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('.*')
    return new RegExp(`^${pattern}$`).test(sourceLine)
}

/**
 * The first line of `block` (from fencedBlocksOf) that `source`, the text of the file at `path`,
 * does not hold in order: `{ text, line }`, or null when every line is there.
 */
export function snippetMismatch(block, source, path = '') {
    const sourceLines = source
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line !== '')
    let at = 0
    for (const [index, { text, line }] of block.lines.entries()) {
        const trimmed = text.trim()
        if (trimmed === '' || ELISION.test(trimmed)) continue
        if (index === 0 && namesFile(trimmed, path)) continue
        while (at < sourceLines.length && !lineMatches(trimmed, sourceLines[at])) at++
        if (at === sourceLines.length) return { text: trimmed, line }
        at++
    }
    return null
}
