---
name: env-variable
description: >
    Adds or changes a backend environment variable: the config module in src/config that reads and
    validates it, the startup check, the env template that lists it, the production compose files
    when it reaches a deploy, a module manifest when it belongs to a module, and the configuration
    page. Use it when the user asks to add a setting, make something configurable through env, or
    rename or remove an env variable.
---

# Environment variable

Sources of truth: `documentation/en/backend/configuration.md` ("How configuration is loaded",
"Match with the env templates"; UA twin `documentation/backend/configuration.md`) and the
config modules in `packages/backend/src/config/`. If they and this skill disagree, they win: tell
the user the skill is stale.

## Step 0: Process

A `feat-XXX` feature on its own branch (`docs/agents/workflow.md`), or part of the feature that
needs the setting. An env variable is public backend behaviour: its docs change in the same PR.

## Steps

Each step is done when its check holds.

1. **Config module.** The variable is read once, in a module of `packages/backend/src/config/`:
   the area's module, or a module of its own when only one job or feature reads it (model:
   `config/audit-events-retention.ts`, read only by its job and the startup check). The module
   declares the variable's empty-value semantics (`default`, `disable` or `error`, "Empty values"
   in the configuration page) in its `*_ENV_SPEC` through `declareEnv`
   (`vendor/utils/env/env-semantics.ts`) and reads it with `createEnvReader(env, spec)`
   (`vendor/utils/env/env-reader.ts`): integers with a default and `{min, max}`, a group of
   variables that only work together with `reader.group`. The module exports a frozen object and
   reports a bad value as its config error, never as a silent fallback. Done: the module's spec
   covers the default, a valid value and a refused one, and `config/env-semantics.spec.ts` passes.
2. **Startup check.** A bad value or combination stops startup in
   `app/start/validate-runtime-config.ts`, which reports every problem at once (a module's check
   is its `config.ts`, returning its problems, in the `config` slot). Done: a spec shows the
   refusal message naming the variable.
3. **Template.** The variable is in exactly one of `packages/backend/.env.example` (what every local
   run needs) or `packages/backend/.env.optional.example` (everything else), with a comment and the
   code's default or a placeholder; a secret only as a placeholder. A required secret that
   `make env` must fill is added to `scripts/env-init.mjs`. Done: one template lists it, the
   other does not.
4. **Deploy.** A variable production needs goes into `.env.prod.example` (marked `[required]` when
   `docker-compose-prod.yml` interpolates it with `${NAME:?…}`). Done: `make verify-compose` is
   green.
5. **Module.** A variable of an optional module is listed in `env.variables` of
   `modules/<name>/module.json`. Done: `make verify-modules` is green.
6. **Docs**, both locales: the area's table in `configuration.md`, and the feature's page when it
   describes the behaviour (the `docs-page` skill). Done: `pnpm docs:build && pnpm docs:verify`
   passes; `make check` is clean.

Renaming or removing a variable walks the same places; this template keeps no aliases for old
names.
