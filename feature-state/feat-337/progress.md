# feat-337: patch transitive dependency vulnerabilities

## State

Done, ready for review.

## Cause

`pnpm audit` / Dependabot (#8, #9, #11, #12, #13): 6 transitive advisories.

| Package     | Was    | Advisory                                                   | Path                                  |
| ----------- | ------ | ---------------------------------------------------------- | ------------------------------------- |
| cross-spawn | 7.0.6  | critical: command injection on Windows batch files         | eslint                                |
| minimatch   | 11.0.3 | high: quadratic compile; moderate: escape(), pattern cache | eslint, @eslint/config-array          |
| ws          | 8.22.0 | high: unbounded automatic pong responses                   | backend: openai, @mistralai/mistralai |
| glob        | 14.0.3 | moderate: `ignore` lacks braceExpandMax                    | @sentry/bundler-plugins, js-beautify  |

minimatch and glob were held back by the existing `pnpm.overrides` floors (`minimatch@<11.0.1`, `glob@>=9 <14.0.2`); `pnpm update --depth Infinity` did not move cross-spawn and ws either.

## Fix

Root `package.json`, `pnpm.overrides`, same format as the existing entries:

- `minimatch@<11.0.8` → `^11.0.8` (resolves 11.0.10)
- `glob@>=9 <14.0.6` → `^14.0.6` (resolves 14.0.7)
- `cross-spawn@>=7 <7.1.0` → `^7.1.0` (resolves 7.1.2), new
- `ws@>=8 <8.23.0` → `^8.23.0` (resolves 8.23.1), new

`pnpm-lock.yaml` regenerated with `pnpm install`.

## Evidence of Completion

- `pnpm audit`: `No known vulnerabilities found` (before: 6, 1 critical, 2 high, 3 moderate).
- `make check`: exit 0. backend 4130 passed, frontend 1871, shared 168 (0 skipped), landing 103, api-playground 122, documentation 26, scripts 133. Lint: 3 warnings in frontend e2e (pre-existing on dev), 0 errors.
    - First run failed at frontend vitest startup with `ENOTEMPTY ... node_modules/.vitest-cache` (two vitest processes clearing the shared cache right after the install); the rerun is green, no code involved.
- PG/Redis suites not in scope (no DB or Redis code changed). ws is used only inside the OpenAI/Mistral SDKs; the backend's own WebSocket server is uWebSockets.js.
- Manual: `pnpm why` shows a single version of each package in the tree: cross-spawn 7.1.2, minimatch 11.0.10, glob 14.0.7, ws 8.23.1.

## Files modified

- `package.json`
- `pnpm-lock.yaml`
- `feature-state/feat-337/progress.md`

## Notes for Next Session

After merge: "Mark feat-337 done" PR. Dependabot alerts close on the default branch, so they stay open until the next release `dev` → `main`.
