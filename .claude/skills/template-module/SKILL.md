---
name: template-module
description: >
    Makes a part of the template an optional module that the base profile leaves out: its code in
    app/modules and the frontend modules folder, its manifest in modules/NAME/module.json (files,
    slots, edits, env, packages, migrations, docs, inBase, requires), its profile, and a base
    project that stays green without it. Use it when the user asks to make something an optional
    module, extract code into a module, or add a new module.
---

# Template module

Sources of truth: `documentation/en/backend/modules.md` (the manifest fields, the profiles,
`make verify-modules`, strip and add; UA twin `documentation/backend/modules.md`), "Modules" in
`documentation/en/backend/architecture.md`, `scripts/modules.mjs` and the manifests `modules/<name>/module.json` (in the template, `push` is
the model with slots, env and a migration). If they and this skill
disagree, they win: tell the user the skill is stale.

## Step 0: Process

A `feat-XXX` feature on its own branch (`docs/agents/workflow.md`); moving an existing part out of
the base is usually several features (one per layer), registered with the `plan-to-features`
skill.

## Steps

Each step is done when its check holds.

1. **Code.** Backend in `packages/backend/src/app/modules/<name>/`, its tables in
   `database/modules/<name>.ts`, frontend in `packages/frontend/src/modules/<name>/`. The base
   reaches the module only through ports and slots, never by an import from base code. Done:
   `layering.spec.ts` and `module-boundary.spec.ts` pass.
2. **Slots.** Every line the module adds to a base file sits in that file's block under
   `// @module-imports` or `// @module-slot <slot>`. Done: no base file names the module outside
   a slot block or an `edits` text.
3. **Manifest** `modules/<name>/module.json`: `files`, `slots`, `edits` (`with` → `without`), `env`,
   `packages`, `migrations` (a module migration of its own, ADR 0008), `docs`, `inBase` (what of
   it stays in base files: contracts, permissions, texts) and `requires`. Done:
   `make verify-modules` is green.
4. **Profile.** Add the module to `full` in the profiles file of the template (modules/profiles.json) (and to any profile that needs
   it with what it `requires`). Done: `make verify-modules` is green.
5. **Byte for byte.** `node scripts/modules.mjs strip <name> --root <copy>` then
   `add <name> --from <template> --root <copy>` gives the tree back; add the module to the
   round-trip list of the template's modules test (scripts/modules.test.mjs). Done: `pnpm test:scripts` passes.
6. **Base project.** In the template, make new-project NAME=scratch-name PROFILE=base DIR=scratch-dir
   (a target of the template's Makefile only), then in it `make check` (which runs `make verify-skills`). Done: green; record it in `feature-state/<feat-id>/progress.md`.
7. **Docs**, both locales: the module list in `modules.md`, the module's own page, listed in its
   manifest's `docs` (the `docs-page` skill). Done: `pnpm docs:build && pnpm docs:verify` passes.
