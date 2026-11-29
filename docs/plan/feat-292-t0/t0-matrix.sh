#!/bin/zsh
# feat-292 T0: paired series, `main` as is vs `main` without the static
# `import '@khmyznikov/pwa-install'`, scenarios S1 and S3, 30 runs each, macOS (local WebKit)
# and Linux (WebKit in Docker, see t0-series.sh), interleaved in one time window.
#
# Usage: WT=<worktree on the base commit> t0-matrix.sh [base-commit]
# Before the series, on each platform: `npx playwright test --project=mock <probe> --list` shows
# both scenarios, and a control run (`t0-series.sh main <platform> S 1`) writes a line.
# Summary: t0-summary.sh t0-results.jsonl
set -u
HERE=${0:A:h}
WT=${WT:?set WT to a worktree; the matrix rewrites MenuButton.vue there}
BASE=${1:-f63529ff}
N=${N:-30}
MB=$WT/packages/frontend/src/components/MenuButton.vue
cd "$WT"
git checkout -q -- . && git switch -q --detach "$BASE"
for pf in macos linux; do
    git checkout -q -- .
    WT=$WT "$HERE/t0-series.sh" main "$pf" S "$N"
    sed -i '' "s|^import '@khmyznikov/pwa-install'$|// probe: no static import|" "$MB"
    grep -q 'probe: no static import' "$MB" || { echo 'no-import edit failed'; exit 1; }
    WT=$WT "$HERE/t0-series.sh" main-no-import "$pf" S "$N"
    git checkout -q -- .
done
echo t0-matrix-done
