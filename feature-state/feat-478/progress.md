# feat-478: Security floors for vite 6, semver 6 and css-what

## State

Review on `chore/feat-478-dev-tool-security-floors`.

## Context

Open Dependabot alerts after release #1323: #28 vite 6.4.5 (critical, dev server RCE when
network-exposed; via vitepress), #25 semver 6.3.1 (ReDoS; via vue devtools > babel), #22–24
css-what 6.2.2 (via documentation node-html-parser). All dev-only tooling.

## Baseline

`origin/dev` @ `4596f455` = `main` after release #1323, whose full CI was green.

## Done

- `pnpm.overrides`: `vitepress>vite` and `@vitejs/plugin-vue@5>vite` `^6.4.5` → `^6.4.6`;
  new floors `semver@>=6 <6.3.2` → `^6.3.2` and `semver@>=7 <7.8.6` → `^7.8.6` (the second is
  the same ReDoS, alert #26, auto-dismissed as dev-only; `pnpm audit` still reported it);
  reasons and review date in `//pnpm.overrides`.
- `documentation/package.json`: `node-html-parser` 9.0.6 → 9.0.22 (css-select 7, css-what 8.1.0).
- Lockfile: vite 6.4.6, semver 6.3.2 / 7.8.6, css-what 8.1.0; no other version moved
  (vite 8.4.4 unchanged).

## Evidence of Completion

- `pnpm audit`: No known vulnerabilities found (before: 1 moderate, semver 7.8.5; Dependabot
  open: #22–25, #28).
- `make check` exit 0: shared 177, landing 103, frontend 2172, backend 4632, documentation 51,
  scripts 287 (0 failed).
- `pnpm docs:build && pnpm docs:verify`: all checks passed (vitepress on vite 6.4.6,
  verify-dist on node-html-parser 9.0.22).
- By hand: frontend dev server (port 5199) with vue devtools serves `/`, `src/App.vue` and the
  inspector overlay (babel on semver 6.3.2), no errors.
- Not needed: e2e, test-pg, test-redis (dev tooling only; no app, bundle or backend code).
