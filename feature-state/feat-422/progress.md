# feat-422 progress

## State

Review. `.github/workflows/docker-images.yml` builds the app image (`Dockerfile`) and the landing image (`packages/landing/Dockerfile`, strict mode) on the release PR to `main`, on push to `main` and on demand, by path. Docs list it (deployment, testing, workflow guide, landing; both locales) and `AGENTS.md` names it among the by-path release checks.

## Evidence of Completion

- Runs by hand. `gh workflow run` answers 404 for a workflow that is not on the default branch yet, so the runs used a throwaway commit on top of a8163b6d that only added the probe branches to the `push` trigger (jobs unchanged); the throwaway branches are deleted.
    - Green, `ci/feat-422-run`: https://github.com/Blazheiko/vibe-template/actions/runs/48762376511 (`app-image` success in 1m50s, `landing-image` success in 20s, including the `index.html` link check).
    - Red, landing probe (`COPY scripts/eslint-rules` removed from `packages/landing/Dockerfile`): https://github.com/Blazheiko/vibe-template/actions/runs/48762416358, `landing-image` failure with `eslint.config.ts(13,25): error TS2307: Cannot find module '../../scripts/eslint-rules/no-brand-cast.mjs'`, `app-image` success.
    - Red, app probe (`COPY --from=builder /app/docs/no-such-folder` in `Dockerfile`): https://github.com/Blazheiko/vibe-template/actions/runs/48762422074, `app-image` failure (`"/app/docs/no-such-folder": not found`), `landing-image` success.
- Locally: both images built with the workflow's arguments; the app check (`test -f dist/index.js -a -f public/index.html`) passed; the landing `index.html` links to `https://app.blazheiko.github.io/{login,register,terms,privacy-policy}`, and the same grep against another address fails.
- `actionlint` 1.7.7 (Docker image): clean except the YAML-anchor `paths: *docker_paths` false positive it also reports for `pg-tests.yml`.
- `make check` exit 0: backend 4292, frontend 2061, landing 103, api-playground 129, shared 171, documentation 34, scripts 240; no skips outside the PG/Redis suites (not in scope: no backend code changed).
- `pnpm docs:build && pnpm docs:verify`: passed.
