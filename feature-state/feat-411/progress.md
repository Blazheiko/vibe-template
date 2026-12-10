# feat-411 — themes module

Task list: docs/plan/template-simplification-f4-tasks.md (feat-411).

## State

- Done 2026-12-10. `modules/themes/module.json`; entry `src/modules/themes/index.ts` (the `palettes` slot) with the
  rules of the extra palettes in `src/modules/themes/palettes.css`. `full` += themes. Probe: `[data-theme=mint]` in
  the CSS of the build.
- The module stylesheet comes after `styles.css`: each of its dark rules sets the dark `--surface-0` again (else the
  light tint of the palette would win over `.dark-theme`); a test holds the dark tint equal for every drawn palette.
- `/theme-boot.js` imports `utils/palettes.ts`, whose module entry imports the stylesheet: the theme-boot build maps
  any `.css` import to an empty module (it was injecting the palettes as a `<style>`, 1162 B gzip, over its 700 B test
  budget).
- `vite.palette.ts` reads both stylesheets, `drawn` lists the palettes there; the contrast and consistency tests run
  over the drawn palettes. Specs about a saved palette as data mock `utils/palettes`; `state-palettes.spec.ts` covers
  an undrawn one (store shows the default, theme-boot leaves index.html's).
- The row and this file were added after the code (the branch started from the feat-410 branch).

## Evidence of Completion

- `make check`: exit 0 — backend 4288, frontend 2060, shared 171, api-playground 129, landing 103,
  documentation 34, scripts 231; cold start /login 139.0 KB of 140.6 KB.
- `make test-pg`: 79 files, 740 passed, 0 skipped. `make test-redis`: 23 files, 257 passed, 0 skipped.
- `pnpm --filter frontend test:e2e`: 371 passed (Chromium, incl. first-frame and default-palette); 82 Firefox tests
  cannot launch locally.
- `pnpm docs:build && pnpm docs:verify`: passed.
- `strip themes && add themes` byte for byte (scripts/modules.test.mjs).
- Golden path (`profiles.sh` locally): base — no palette rules in the build, module routes 404, MFA sign-in; full —
  found; base + `template:add` of every module — `requires` refused, schema catalog identical.
- profiles.yml: run 48583118269 green on attempt 3 (attempts 1-2: Redis timing tests on GitHub runners).
