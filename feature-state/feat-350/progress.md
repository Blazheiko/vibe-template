# feat-350: the page scrolls in the window, a sticky header

Owner: Blazheiko. Branch: `refactor/feat-350-window-scroll`. Registry: #1125.
Plan: `docs/plan/window-scroll-plan.md`; task list: `docs/plan/window-scroll-tasks.md`.

## Current state

T0 done (registry, branch, baseline). Next: T1 (three-engine e2e projects).

| Task | Status |
| ---- | ------ |
| T0   | done   |
| T1   | —      |
| T2   | —      |
| T3   | —      |
| T4   | —      |
| T5   | —      |
| T6   | —      |
| T7   | —      |
| T8   | —      |
| T9   | —      |
| T10  | —      |
| T11  | —      |
| T12  | —      |

## Environment

- Machine: Apple M1 Pro, MacBookPro18,1, macOS 27.2.1. Playwright 1.64.1.
- **Local Playwright-Firefox does not start** on this machine: `browserType.launch` → Firefox exits
  with `Could not find profile folder` (firefox-1555 and firefox-1543, also when run directly with an
  existing `-profile` dir, also outside the sandbox; `playwright install --force firefox` did not
  help). Decision (owner, 2026-12-05): the Firefox runs (`mock-firefox`) go through the official
  Linux image `mcr.microsoft.com/playwright:v1.64.1-noble` in Docker; chromium (`mock`) and WebKit
  (`mock-webkit`) run locally. Runner (local helper, not in the repo): the repo is mounted read-only
  and rsynced into a container volume without `node_modules`/`dist`, Node 24.22.2 + pnpm 9.15.0,
  `pnpm install --frozen-lockfile`, `shared` built, then `playwright test --reporter=line <args>`.
  Use `--project=<name>` (with `=`; a bare `--project` swallows the file arguments).
  Check: `install-app-firefox.spec.ts` (needs Firefox) and `page-scroll.spec.ts` in `mock` in the
  container — 17 passed (33 s).

## Baseline (dev @ 9a197809, 2026-12-05)

- `./init.sh`: first run red on one backend test,
  `upload-limits.transport.spec.ts` › "does not buffer 20 parallel 50 MiB uploads" (load average 15
  at the time); the file alone 3/3 green; second `./init.sh` green (3 min 06 s): backend 4140,
  frontend 1882, landing 103, api-playground 129. Timing-sensitive under load, unrelated to the
  frontend.
- `pnpm --filter frontend test`: 133 files, 1882 tests.
- `pnpm --filter frontend test:e2e` (local, 1 min 17 s wall): 270 passed, 4 failed — all four are
  the Firefox launch failure above (`[firefox]` mobile-layout ×2, vue.spec, `[mock]`
  install-app-firefox). Tests per project (`--list`): chromium 3, firefox 3, webkit 3,
  Mobile Safari 3, mock 253 (38 files), sentry 9.
- Scroll scenarios in `mock` (`--list`): page-scroll 16, app-header 28, account-layout 7,
  admin-tables 5, admin-staff-mfa 3.
- `e2e-visual` baselines: `pnpm --filter frontend test:visual --update-snapshots` on 9a197809, 64
  snapshots, 64 passed (1 min 17 s), this machine.

## Findings to keep (engines, reload, anchoring)

—

## Evidence of Completion

—
