// The modules of the template (modules/<name>/module.json) and the tree operations on them:
//
//   node scripts/modules.mjs check                                  (make verify-modules)
//   node scripts/modules.mjs strip <module…> --root <dir>
//   node scripts/modules.mjs add <module…> --from <template dir> --root <dir>
//
// A manifest lists the files of a module, its lines in the named slots of the assembly points
// (`// @module-imports`, `// @module-slot <name>`), its edits of base text (a phrase that names
// the module, such as pgvector on the landing), its env variables, package dependencies and
// scripts, migrations, own SQL, infrastructure needs, documentation pages, what of it still lives
// in base files, and the modules it requires. modules/profiles.json names the modules of each
// profile; only `new-project` reads it.
//
// `strip` takes modules out of a tree: their files, their slot lines and their edits (`with` back
// to `without`), the entries of their files in eslint-suppressions.json. `add` puts them back from
// a template tree: the files are copied (with their suppressions), the lines go
// back to their slots, the edits are made again. Both work on
// files only (no database), check everything before writing (the slots and their lines, files
// already taken, `requires` both ways) and apply all or none (scripts/change-plan.mjs). `strip`
// then `add` gives the tree back byte for byte. Env, packages, migrations and SQL are declared
// here and checked; new-project and template:add apply them.
//
// Documentation: documentation/en/backend/modules.md.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { applyPlan } from './change-plan.mjs'

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

export const MODULES_DIR = 'modules'
export const PROFILES_FILE = `${MODULES_DIR}/profiles.json`
const MANIFEST = 'module.json'
const NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/
/** The folders whose every file belongs to the module named by its subfolder. */
const MODULE_ROOTS = ['packages/backend/src/app/modules', 'packages/frontend/src/modules']
/** Files an operating system drops into a folder: never a file of a module. */
const OS_JUNK = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini'])
const IMPORTS = 'imports'
/**
 * The ESLint suppressions ratchet: its entries name files, so the entries of a module's files go
 * with them (strip drops them, add takes them back from the template). ESLint writes it as
 * two-space JSON with sorted keys and no final newline; so is it written here.
 */
export const SUPPRESSIONS_FILE = 'eslint-suppressions.json'

// ---------------------------------------------------------------------------------------------
// Manifests

const isString = (value) => typeof value === 'string' && value !== ''
const isStringList = (value) => Array.isArray(value) && value.every(isString)
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)

/** Why `manifest` (read from modules/<folder>/module.json) is not a manifest; empty when it is. */
export function manifestShapeProblems(manifest, folder) {
    const at = `${MODULES_DIR}/${folder}/${MANIFEST}`
    if (!isObject(manifest)) return [`${at}: not a JSON object`]
    const problems = []
    const expect = (ok, what) => {
        if (!ok) problems.push(`${at}: ${what}`)
    }
    expect(manifest.name === folder, `name must be "${folder}", the name of its folder`)
    expect(NAME.test(folder), 'the folder name must be kebab-case')
    expect(isString(manifest.description), 'description: a non-empty string')
    for (const key of ['requires', 'files', 'migrations', 'sql', 'docs']) {
        expect(isStringList(manifest[key]), `${key}: a list of strings`)
    }
    expect(
        Array.isArray(manifest.slots) &&
            manifest.slots.every(
                (slot) =>
                    isObject(slot) &&
                    isString(slot.file) &&
                    isString(slot.slot) &&
                    isStringList(slot.lines) &&
                    slot.lines.length > 0 &&
                    (slot.after === undefined || isStringList(slot.after)),
            ),
        'slots: a list of { file, slot, lines, after? }',
    )
    expect(
        isObject(manifest.env) &&
            (Object.keys(manifest.env).length === 0 ||
                (isString(manifest.env.file) && isStringList(manifest.env.variables))),
        'env: {} or { file, variables }',
    )
    expect(
        isObject(manifest.packages) &&
            Object.values(manifest.packages).every(
                (entry) =>
                    isObject(entry) &&
                    (entry.dependencies === undefined || isStringList(entry.dependencies)) &&
                    (entry.scripts === undefined || isStringList(entry.scripts)),
            ),
        'packages: { "<package.json>": { dependencies?, scripts? } }',
    )
    expect(
        Array.isArray(manifest.edits) &&
            manifest.edits.every(
                (edit) =>
                    isObject(edit) &&
                    isString(edit.file) &&
                    isString(edit.with) &&
                    typeof edit.without === 'string' &&
                    edit.with !== edit.without,
            ),
        'edits: a list of { file, with, without } (two different texts)',
    )
    expect(isObject(manifest.infrastructure), 'infrastructure: an object')
    expect(
        Array.isArray(manifest.inBase) &&
            manifest.inBase.every(
                (entry) => isObject(entry) && isString(entry.path) && isString(entry.what),
            ),
        'inBase: a list of { path, what }',
    )
    return problems
}

/**
 * The manifests under `root`, by name. Throws on a manifest that is not one (its shape, not the
 * tree: checkModules() holds the tree to them).
 */
export function loadManifests(root) {
    const dir = join(root, MODULES_DIR)
    const manifests = new Map()
    if (!existsSync(dir)) return manifests
    const problems = []
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue
        const file = join(dir, entry.name, MANIFEST)
        if (!existsSync(file)) {
            problems.push(`${MODULES_DIR}/${entry.name}: no ${MANIFEST}`)
            continue
        }
        let manifest
        try {
            manifest = JSON.parse(readFileSync(file, 'utf8'))
        } catch (error) {
            problems.push(`${MODULES_DIR}/${entry.name}/${MANIFEST}: ${error.message}`)
            continue
        }
        const shape = manifestShapeProblems(manifest, entry.name)
        if (shape.length > 0) problems.push(...shape)
        else manifests.set(entry.name, manifest)
    }
    if (problems.length > 0)
        throw new Error(`Invalid module manifests:\n  - ${problems.join('\n  - ')}`)
    return new Map([...manifests].sort(([a], [b]) => a.localeCompare(b)))
}

/** modules/profiles.json: { "<profile>": ["<module>", …] }. */
export function loadProfiles(root) {
    return JSON.parse(readFileSync(join(root, PROFILES_FILE), 'utf8'))
}

/** True when `path` is `entry` or, for a folder entry (ending with `/`), inside it. */
const ownedBy = (path, entry) => (entry.endsWith('/') ? path.startsWith(entry) : path === entry)
/** True when one entry covers the other (the same path, or one inside the other's folder). */
const overlaps = (a, b) => ownedBy(a, b) || ownedBy(b, a)

/** Every file under the folder `path` of `root`, as paths from `root`, without OS junk. */
function filesUnder(root, path) {
    const found = []
    const walk = (rel) => {
        for (const entry of readdirSync(join(root, rel), { withFileTypes: true })) {
            const child = `${rel}/${entry.name}`
            if (entry.isDirectory()) walk(child)
            else if (!OS_JUNK.has(entry.name)) found.push(child)
        }
    }
    walk(path.replace(/\/$/, ''))
    return found.sort()
}

/** Every file a module's `files` name under `root`. */
export const moduleFiles = (root, manifest) =>
    manifest.files.flatMap((entry) =>
        entry.endsWith('/')
            ? filesUnder(root, entry)
            : existsSync(join(root, entry))
              ? [entry]
              : [],
    )

/** The modules each module requires, transitively; throws on a cycle or an unknown name. */
function requiresClosure(manifests, name, seen = []) {
    if (seen.includes(name)) throw new Error(`requires cycle: ${[...seen, name].join(' -> ')}`)
    const manifest = manifests.get(name)
    if (manifest === undefined) throw new Error(`unknown module ${name}`)
    return [
        ...new Set(
            manifest.requires.flatMap((dep) => [
                dep,
                ...requiresClosure(manifests, dep, [...seen, name]),
            ]),
        ),
    ]
}

// ---------------------------------------------------------------------------------------------
// Slots

const anchorOf = (slot) => (slot === IMPORTS ? '// @module-imports' : `// @module-slot ${slot}`)
const ANCHOR_LINE = /^\s*\/\/ @module-(imports|slot (\S+))$/

/** The line indexes of the anchor of `slot` in `lines`. */
const anchorIndexes = (lines, slot) =>
    lines.flatMap((line, index) => (line.trim() === anchorOf(slot) ? [index] : []))

/** Every slot entry of every manifest, with its module. */
const slotEntries = (manifests) =>
    [...manifests.values()].flatMap((manifest) =>
        manifest.slots.map((entry) => ({ ...entry, module: manifest.name })),
    )

/**
 * The module blocks right under the anchor at `anchor` in `lines`: the run of blocks of
 * `candidates` (entries of this file and slot) that follow each other from the anchor on.
 */
function regionOf(lines, anchor, candidates) {
    const blocks = []
    let pos = anchor + 1
    const left = [...candidates]
    for (;;) {
        const index = left.findIndex((entry) =>
            entry.lines.every((line, offset) => lines[pos + offset] === line),
        )
        if (index === -1) return blocks
        const [entry] = left.splice(index, 1)
        blocks.push({ module: entry.module, start: pos, end: pos + entry.lines.length })
        pos += entry.lines.length
    }
}

/** The one anchor of `slot` in `text` (as lines), or a problem. */
function findAnchor(lines, entry) {
    const found = anchorIndexes(lines, entry.slot)
    if (found.length === 1) return { anchor: found[0] }
    return {
        problem:
            found.length === 0
                ? `${entry.file}: no ${anchorOf(entry.slot)} (the slot of ${entry.module})`
                : `${entry.file}: ${anchorOf(entry.slot)} ${String(found.length)} times`,
    }
}

/** `text` with the block of `entry` taken out of its slot, or a problem. */
function takeOut(text, entry, candidates) {
    const lines = text.split('\n')
    const { anchor, problem } = findAnchor(lines, entry)
    if (problem !== undefined) return { problem }
    const block = regionOf(lines, anchor, candidates).find((b) => b.module === entry.module)
    if (block === undefined) {
        return {
            problem:
                `${entry.file}: the lines of ${entry.module} are not under ${anchorOf(entry.slot)} ` +
                'as its manifest names them (changed by hand?)',
        }
    }
    lines.splice(block.start, block.end - block.start)
    return { text: lines.join('\n') }
}

/**
 * `text` with the block of `entry` put into its slot: right under the anchor, or after the last
 * block of a module its `after` names. A problem when the slot is missing or holds it already.
 */
function putIn(text, entry, candidates) {
    const lines = text.split('\n')
    const { anchor, problem } = findAnchor(lines, entry)
    if (problem !== undefined) return { problem }
    const region = regionOf(lines, anchor, candidates)
    if (
        region.some((b) => b.module === entry.module) ||
        lines.some((line, index) =>
            entry.lines.every((own, offset) => lines[index + offset] === own),
        )
    ) {
        return { problem: `${entry.file}: the lines of ${entry.module} are there already` }
    }
    let at = anchor + 1
    for (const b of region) if ((entry.after ?? []).includes(b.module)) at = b.end
    lines.splice(at, 0, ...entry.lines)
    return { text: lines.join('\n') }
}

// ---------------------------------------------------------------------------------------------
// The check (make verify-modules)

/** How many times `part` occurs in `text`. */
const occurrences = (text, part) => text.split(part).length - 1

/**
 * The edits of `names` applied to `writes` (a file already written there is edited further):
 * `from` replaced by `to` in each file, where `from` must be there exactly once.
 */
function editTexts(root, manifests, names, writes, direction, problems) {
    for (const name of names) {
        for (const edit of manifests.get(name).edits) {
            const [from, to] =
                direction === 'strip' ? [edit.with, edit.without] : [edit.without, edit.with]
            const written = writes.find((write) => write.path === edit.file)
            if (written === undefined && !existsSync(join(root, edit.file))) {
                problems.push(`${edit.file} does not exist (an edit of ${name})`)
                continue
            }
            const text = written?.text ?? readFileSync(join(root, edit.file), 'utf8')
            if (occurrences(text, from) !== 1 || (direction === 'add' && text.includes(to))) {
                problems.push(
                    `${edit.file}: ${JSON.stringify(from)} is not there exactly once ` +
                        `(the edit of ${name}; changed by hand?)`,
                )
                continue
            }
            const next = text.replace(from, () => to)
            if (written !== undefined) written.text = next
            else writes.push({ path: edit.file, text: next })
        }
    }
    return writes
}

/** Whether `name` is set in the env file text (`NAME=` or a commented `# NAME=`). */
const envHas = (text, name) => new RegExp(`^(# ?)?${name}=`, 'm').test(text)

/**
 * Everything that does not hold between the manifests, the profiles and the tree under `root`;
 * empty when all holds:
 * - every path a manifest names exists (files, migrations, sql, docs, inBase), every file of a
 *   module belongs to exactly one manifest, and every file under app/modules/<name>/ (backend)
 *   and src/modules/<name>/ (frontend) to the manifest <name>;
 * - every slot a manifest names exists once in its file and holds the module's lines under it;
 * - env variables, package dependencies and scripts are where the manifest says;
 * - `requires` names modules, without a cycle; every profile names modules and is closed under
 *   `requires`; `full` holds every module (the template only: a generated project has no
 *   profiles file).
 */
export function checkModules(root = REPO_ROOT) {
    let manifests
    try {
        manifests = loadManifests(root)
    } catch (error) {
        return [error.message]
    }
    const problems = []
    const exists = (path) => existsSync(join(root, path))

    // Paths.
    const owners = []
    for (const manifest of manifests.values()) {
        const { name } = manifest
        for (const entry of [...manifest.files, ...manifest.migrations, ...manifest.docs]) {
            if (!exists(entry)) problems.push(`${name}: ${entry} does not exist`)
            else if (entry.endsWith('/') !== statSync(join(root, entry)).isDirectory()) {
                problems.push(`${name}: ${entry} is ${entry.endsWith('/') ? 'not ' : ''}a folder`)
            }
            owners.push({ name, entry })
        }
        for (const path of [...manifest.sql, ...manifest.inBase.map((entry) => entry.path)]) {
            if (!exists(path)) problems.push(`${name}: ${path} does not exist`)
        }
        for (const path of manifest.sql) {
            if (!manifest.files.some((entry) => ownedBy(path, entry))) {
                problems.push(`${name}: its SQL ${path} is not one of its files`)
            }
        }
    }
    for (const manifest of manifests.values()) {
        for (const entry of manifest.inBase) {
            if (owners.some((owner) => overlaps(owner.entry, entry.path))) {
                problems.push(
                    `${manifest.name}: inBase ${entry.path} is a file of a module, not of the base`,
                )
            }
        }
    }
    for (let i = 0; i < owners.length; i++) {
        for (let j = i + 1; j < owners.length; j++) {
            if (overlaps(owners[i].entry, owners[j].entry)) {
                problems.push(
                    `${owners[i].entry} (${owners[i].name}) and ${owners[j].entry} (${owners[j].name}) ` +
                        'name the same files: a file belongs to one manifest',
                )
            }
        }
    }
    for (const base of MODULE_ROOTS) {
        if (!exists(base)) continue
        for (const file of filesUnder(root, base)) {
            const folder = file.slice(base.length + 1).split('/')[0]
            const manifest = manifests.get(folder)
            if (manifest === undefined)
                problems.push(`${file}: no manifest ${MODULES_DIR}/${folder}`)
            else if (!manifest.files.some((entry) => ownedBy(file, entry))) {
                problems.push(`${file}: not in the files of ${folder}`)
            }
        }
    }

    // Slots.
    const entries = slotEntries(manifests)
    for (const entry of entries) {
        if (!exists(entry.file)) {
            problems.push(`${entry.module}: ${entry.file} does not exist`)
            continue
        }
        for (const after of entry.after ?? []) {
            if (!manifests.has(after))
                problems.push(`${entry.module}: after names no module ${after}`)
        }
        const lines = readFileSync(join(root, entry.file), 'utf8').split('\n')
        const { anchor, problem } = findAnchor(lines, entry)
        if (problem !== undefined) {
            problems.push(problem)
            continue
        }
        const same = entries.filter((e) => e.file === entry.file && e.slot === entry.slot)
        if (same.filter((e) => e.module === entry.module).length > 1) {
            problems.push(
                `${entry.module}: two entries for ${anchorOf(entry.slot)} in ${entry.file}`,
            )
        }
        const region = regionOf(lines, anchor, same)
        if (!region.some((b) => b.module === entry.module)) {
            problems.push(
                `${entry.file}: the lines of ${entry.module} are not right under ` +
                    `${anchorOf(entry.slot)} (with the other modules' blocks of that slot)`,
            )
        }
    }
    for (const file of new Set(entries.map((entry) => entry.file))) {
        if (!exists(file)) continue
        for (const line of readFileSync(join(root, file), 'utf8').split('\n')) {
            const match = ANCHOR_LINE.exec(line.trim())
            if (match?.[2] === IMPORTS) problems.push(`${file}: "${IMPORTS}" is not a slot name`)
        }
    }

    // Edits: the text of an installed module is in its file once.
    const installed = installedModules(root, manifests)
    for (const manifest of manifests.values()) {
        for (const edit of manifest.edits) {
            if (!exists(edit.file)) {
                problems.push(`${manifest.name}: ${edit.file} does not exist (an edit)`)
                continue
            }
            const text = readFileSync(join(root, edit.file), 'utf8')
            const expected = installed.includes(manifest.name) ? edit.with : edit.without
            if (occurrences(text, expected) !== 1) {
                problems.push(
                    `${manifest.name}: ${edit.file} holds ${JSON.stringify(expected)} ` +
                        `${String(occurrences(text, expected))} times, not once`,
                )
            }
        }
    }

    // Env, packages.
    for (const manifest of manifests.values()) {
        const { name, env } = manifest
        if (env.file !== undefined) {
            if (!exists(env.file)) problems.push(`${name}: ${env.file} does not exist`)
            else {
                const text = readFileSync(join(root, env.file), 'utf8')
                for (const variable of env.variables) {
                    if (!envHas(text, variable))
                        problems.push(`${name}: ${variable} is not in ${env.file}`)
                }
            }
        }
        for (const [file, { dependencies = [], scripts = [] }] of Object.entries(
            manifest.packages,
        )) {
            if (!exists(file)) {
                problems.push(`${name}: ${file} does not exist`)
                continue
            }
            const pkg = JSON.parse(readFileSync(join(root, file), 'utf8'))
            for (const dep of dependencies) {
                if (
                    pkg.dependencies?.[dep] === undefined &&
                    pkg.devDependencies?.[dep] === undefined
                ) {
                    problems.push(`${name}: ${dep} is not a dependency in ${file}`)
                }
            }
            for (const script of scripts) {
                if (pkg.scripts?.[script] === undefined) {
                    problems.push(`${name}: no script ${script} in ${file}`)
                }
            }
        }
    }

    // Requires, profiles.
    for (const manifest of manifests.values()) {
        for (const dep of manifest.requires) {
            if (!manifests.has(dep))
                problems.push(`${manifest.name}: requires an unknown module ${dep}`)
        }
        try {
            requiresClosure(manifests, manifest.name)
        } catch (error) {
            if (/cycle/.test(error.message)) problems.push(`${manifest.name}: ${error.message}`)
        }
    }
    // A project made by new-project has no profiles: its modules are in .template.json. The
    // template (no .template.json) has to have them: new-project reads them.
    if (!exists(PROFILES_FILE) && !exists('.template.json')) {
        problems.push(`${PROFILES_FILE} does not exist (needed without .template.json)`)
    }
    if (exists(PROFILES_FILE)) {
        const profiles = loadProfiles(root)
        for (const required of ['base', 'full']) {
            if (!Array.isArray(profiles[required]))
                problems.push(`${PROFILES_FILE}: no profile ${required}`)
        }
        for (const [profile, names] of Object.entries(profiles)) {
            if (!isStringList(names) && !(Array.isArray(names) && names.length === 0)) {
                problems.push(`${PROFILES_FILE}: ${profile} is not a list of module names`)
                continue
            }
            for (const name of names) {
                const manifest = manifests.get(name)
                if (manifest === undefined) {
                    problems.push(`${PROFILES_FILE}: ${profile} names an unknown module ${name}`)
                    continue
                }
                for (const dep of manifest.requires) {
                    if (!names.includes(dep)) {
                        problems.push(
                            `${PROFILES_FILE}: ${profile} has ${name} without ${dep}, which it requires`,
                        )
                    }
                }
            }
        }
        const missing = [...manifests.keys()].filter(
            (name) => !(profiles.full ?? []).includes(name),
        )
        if (missing.length > 0) problems.push(`${PROFILES_FILE}: full lacks ${missing.join(', ')}`)
    }
    return problems
}

// ---------------------------------------------------------------------------------------------
// Tree operations

/** The modules whose files are in `root`: a module is installed when its first file is there. */
export function installedModules(root, manifests) {
    return [...manifests.values()]
        .filter((manifest) => existsSync(join(root, manifest.files[0])))
        .map((manifest) => manifest.name)
}

/** The slot files of `entries`, each edited by `edit` in turn; problems are collected. */
function editSlots(root, entries, edit, problems) {
    const texts = new Map()
    for (const entry of entries) {
        if (!existsSync(join(root, entry.file))) {
            problems.push(`${entry.file} does not exist (a slot of ${entry.module})`)
            continue
        }
        const before = texts.get(entry.file) ?? readFileSync(join(root, entry.file), 'utf8')
        const result = edit(before, entry)
        if (result.problem !== undefined) problems.push(result.problem)
        else texts.set(entry.file, result.text)
    }
    return [...texts].map(([path, text]) => ({ path, text }))
}

/**
 * The plan of taking `names` out of `root`: { deletes, writes, prune, problems }. Reads only. A
 * problem is an unknown or absent module, a module left in the tree that requires one of
 * `names`, or a slot whose lines are not as the manifest names them.
 */
const readSuppressions = (root) =>
    existsSync(join(root, SUPPRESSIONS_FILE))
        ? JSON.parse(readFileSync(join(root, SUPPRESSIONS_FILE), 'utf8'))
        : null

const suppressionsWrite = (entries) => ({
    path: SUPPRESSIONS_FILE,
    bytes: Buffer.from(
        JSON.stringify(
            Object.fromEntries(Object.entries(entries).sort(([a], [b]) => (a < b ? -1 : 1))),
            null,
            2,
        ),
    ),
})

/** The suppressions of `root` without the entries of `deleted` (files or folders), or null. */
function suppressionsWithout(root, deleted) {
    const entries = readSuppressions(root)
    if (entries === null) return null
    const gone = (file) => deleted.some((path) => file === path || file.startsWith(`${path}/`))
    const kept = Object.entries(entries).filter(([file]) => !gone(file))
    return kept.length === Object.keys(entries).length
        ? null
        : suppressionsWrite(Object.fromEntries(kept))
}

/** The suppressions of `root` with the entries of `files` taken from `source`, or null. */
function suppressionsWith(root, source, files) {
    const entries = readSuppressions(root)
    const template = readSuppressions(source)
    if (entries === null || template === null) return null
    const added = files.filter((file) => Object.hasOwn(template, file))
    if (added.length === 0) return null
    return suppressionsWrite({
        ...entries,
        ...Object.fromEntries(added.map((file) => [file, template[file]])),
    })
}

export function planStrip(root, names, { manifests = loadManifests(root) } = {}) {
    const problems = []
    const installed = installedModules(root, manifests)
    for (const name of names) {
        if (!manifests.has(name))
            problems.push(`no module ${name} (${MODULES_DIR}/${name}/${MANIFEST})`)
        else if (!installed.includes(name)) problems.push(`${name} is not in this tree`)
    }
    if (problems.length > 0) return { deletes: [], writes: [], prune: [], problems }
    for (const other of installed.filter((name) => !names.includes(name))) {
        for (const dep of manifests.get(other).requires) {
            if (names.includes(dep))
                problems.push(`${other} requires ${dep}: strip ${other} too, or keep ${dep}`)
        }
    }
    const all = slotEntries(manifests)
    const own = all.filter((entry) => names.includes(entry.module))
    const candidates = (entry) => all.filter((e) => e.file === entry.file && e.slot === entry.slot)
    const writes = editTexts(
        root,
        manifests,
        names,
        editSlots(root, own, (text, entry) => takeOut(text, entry, candidates(entry)), problems),
        'strip',
        problems,
    )
    const deletes = names.flatMap((name) =>
        manifests
            .get(name)
            .files.filter((entry) => existsSync(join(root, entry)))
            .map((entry) => entry.replace(/\/$/, '')),
    )
    const suppressions = suppressionsWithout(root, deletes)
    if (suppressions !== null) writes.push(suppressions)
    return { deletes, writes, prune: deletes, problems }
}

/**
 * The plan of putting `names` into `root` from the template tree `source`: { writes, problems }.
 * Reads only. The manifests come from `source`. A problem is an unknown module, one already in
 * the tree, a module it requires that is neither in the tree nor among `names`, a file of the
 * module already taken in the tree, or a slot that is missing or already holds its lines.
 * `installed` names the modules of the tree (template:add: `modules` of .template.json); by
 * default, the modules whose first file is there.
 */
export function planAdd(root, names, source, { installed: given } = {}) {
    const manifests = loadManifests(source)
    const problems = []
    for (const name of names) {
        if (!manifests.has(name)) problems.push(`no module ${name} in ${source}`)
    }
    if (problems.length > 0) return { writes: [], deletes: [], problems }
    const installed = given ?? installedModules(root, manifests)
    const already = names.filter((name) => installed.includes(name))
    if (already.length > 0) {
        return {
            writes: [],
            deletes: [],
            problems: already.map((name) => `${name} is in this tree already`),
        }
    }
    for (const name of names) {
        for (const dep of manifests.get(name).requires) {
            if (!installed.includes(dep) && !names.includes(dep)) {
                problems.push(
                    `${name} requires ${dep}: add ${dep} first, or together (add ${dep} ${name})`,
                )
            }
        }
    }
    const writes = []
    for (const name of names) {
        for (const path of moduleFiles(source, manifests.get(name))) {
            if (existsSync(join(root, path))) problems.push(`${path} is taken in this tree`)
            writes.push({ path, bytes: readFileSync(join(source, path)) })
        }
    }
    const suppressions = suppressionsWith(
        root,
        source,
        writes.map((write) => write.path),
    )
    if (suppressions !== null) writes.push(suppressions)
    const all = slotEntries(manifests)
    const own = all.filter((entry) => names.includes(entry.module))
    const candidates = (entry) => all.filter((e) => e.file === entry.file && e.slot === entry.slot)
    writes.push(
        ...editSlots(root, own, (text, entry) => putIn(text, entry, candidates(entry)), problems),
    )
    editTexts(root, manifests, names, writes, 'add', problems)
    return { writes, deletes: [], problems }
}

const refuse = (verb, names, problems) =>
    new Error(
        `Refusing to ${verb} ${names.join(' ')}; nothing was changed.\n  - ${problems.join('\n  - ')}`,
    )

/** Takes `names` out of `root`, all or none (planStrip, then applyPlan). */
export function strip({ root, names, faultAt, manifests }) {
    const plan = planStrip(root, names, manifests === undefined ? {} : { manifests })
    if (plan.problems.length > 0) throw refuse('strip', names, plan.problems)
    applyPlan(root, plan, { label: `Stripping ${names.join(' ')}`, faultAt })
    return plan
}

/** Puts `names` into `root` from the template tree `source`, all or none (planAdd, then applyPlan). */
export function add({ root, names, source, faultAt }) {
    const plan = planAdd(root, names, source)
    if (plan.problems.length > 0) throw refuse('add', names, plan.problems)
    applyPlan(root, plan, { label: `Adding ${names.join(' ')}`, faultAt })
    return plan
}

// ---------------------------------------------------------------------------------------------
// Command line

const USAGE = `Usage:
  node scripts/modules.mjs check
  node scripts/modules.mjs strip <module…> --root <dir>
  node scripts/modules.mjs add <module…> --from <template dir> --root <dir>

check: the manifests (modules/<name>/module.json) and modules/profiles.json against this tree.
strip / add: take modules out of the tree at --root, or put them back from a template tree;
files and slot lines only, all or none. Docs: documentation/en/backend/modules.md`

export function parseArgs(argv) {
    const [command, ...rest] = argv
    const options = { command, names: [], root: undefined, from: undefined }
    for (let i = 0; i < rest.length; i++) {
        const arg = rest[i]
        if (arg === '--root' || arg === '--from') {
            const value = rest[++i]
            if (value === undefined || value.startsWith('-'))
                throw new Error(`${arg} needs a value`)
            options[arg.slice(2)] = value
        } else if (arg.startsWith('-')) throw new Error(`unknown option ${arg}`)
        else options.names.push(arg)
    }
    return options
}

function main() {
    const options = parseArgs(process.argv.slice(2))
    if (options.command === 'check') {
        const checkRoot = options.root === undefined ? REPO_ROOT : resolve(options.root)
        const problems = checkModules(checkRoot)
        if (problems.length > 0) {
            console.error(`Module manifests do not match the tree:\n  - ${problems.join('\n  - ')}`)
            process.exit(1)
        }
        const count = loadManifests(checkRoot).size
        const profiles = existsSync(join(checkRoot, PROFILES_FILE)) ? ' and the profiles' : ''
        console.log(`verify-modules: ${String(count)} manifests${profiles} match the tree`)
        return
    }
    if (
        !['strip', 'add'].includes(options.command) ||
        options.names.length === 0 ||
        options.root === undefined
    ) {
        console.log(USAGE)
        process.exit(options.command === undefined ? 0 : 1)
    }
    const root = resolve(options.root)
    if (options.command === 'strip') {
        const plan = strip({ root, names: options.names })
        for (const path of plan.deletes) console.log(`removed  ${path}`)
        for (const { path } of plan.writes) console.log(`edited   ${path}`)
        return
    }
    if (options.from === undefined) throw new Error('add needs --from <template dir>')
    const plan = add({ root, names: options.names, source: resolve(options.from) })
    console.log(`added ${options.names.join(' ')}: ${String(plan.writes.length)} files written`)
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
    try {
        main()
    } catch (error) {
        console.error(error instanceof Error ? error.message : error)
        process.exit(1)
    }
}
