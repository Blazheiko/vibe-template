import { createHash } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// The backend `src/` directory: keys are taken from paths relative to it, so the same test file
// gets the same key in every checkout and worktree.
const SRC_ROOT = fileURLToPath(new URL('../../', import.meta.url))

/** The path of a test file relative to `src/`, with `/` separators. */
export const relativeTestPath = (fileUrl: string): string =>
    path.relative(SRC_ROOT, fileURLToPath(fileUrl)).split(path.sep).join('/')

const digest = (text: string): string => createHash('sha256').update(text).digest('hex')

/** 12 hex characters naming the test file (plus the salt, if any) in generated emails. */
export const emailKeyOf = (relativePath: string, salt = ''): string =>
    digest(`${relativePath}#${salt}`).slice(0, 12)

/**
 * 6 digits naming the test file in generated phone numbers. The space is finite, so
 * `factories-collisions.spec.ts` checks that no two PG test files share a prefix.
 */
export const phonePrefixOf = (relativePath: string, salt = ''): string =>
    String(
        Number.parseInt(digest(`phone:${relativePath}#${salt}`).slice(0, 12), 16) % 1_000_000,
    ).padStart(6, '0')
