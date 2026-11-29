#!/bin/zsh
# feat-292 T0: a paired repeat of one contested cell (plan, "Повтор спірних серій").
# Usage: WT=<worktree> t0-repeat.sh <n> <platform> <grep>   -> results in repeat<n>/
set -u
HERE=${0:A:h}
WT=${WT:?set WT}
MB=$WT/packages/frontend/src/components/MenuButton.vue
OUT=$HERE/repeat$1
mkdir -p "$OUT"
cd "$WT" && git checkout -q -- .
OUT_DIR=$OUT "$HERE/t0-series.sh" main "$2" "$3" 30
sed -i '' "s|^import '@khmyznikov/pwa-install'$|// probe: no static import|" "$MB"
grep -q 'probe: no static import' "$MB" || { echo 'no-import edit failed'; exit 1; }
OUT_DIR=$OUT "$HERE/t0-series.sh" main-no-import "$2" "$3" 30
git checkout -q -- .
echo t0-repeat-done
