import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** packages/frontend/src/, with the trailing slash. */
export const SRC = fileURLToPath(new URL('../', import.meta.url))

/** The files under `dir` whose name matches `names`; the tests (`__tests__`) are left out. */
export const sourceFiles = (dir: string, names: RegExp): string[] =>
    readdirSync(dir).flatMap((name) => {
        const path = join(dir, name)
        if (statSync(path).isDirectory())
            return name === '__tests__' ? [] : sourceFiles(path, names)
        return names.test(name) ? [path] : []
    })

/** The source files (relative to src/) whose text matches `pattern`. */
export const filesMatching = (pattern: RegExp, names: RegExp): string[] =>
    sourceFiles(SRC, names)
        .filter((path) => pattern.test(readFileSync(path, 'utf8')))
        .map((path) => path.slice(SRC.length))
