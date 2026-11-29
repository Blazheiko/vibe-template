#!/bin/zsh
set -u
# Phase A as it ran (paths replaced by $PROBE_DIR / $REPO); kept as a record, superseded by ../t0-*.sh.
P=$PROBE_DIR
WT=$REPO/.claude/worktrees/feat-281-probe
MB=$WT/packages/frontend/src/components/MenuButton.vue
N=${N:-30}
rm -f $P/results.jsonl $P/series-log.jsonl
cd $WT
# V0: main as is
git checkout -q -- . ; git switch -q --detach f63529ff
for pf in macos linux; do $P/series.sh main $pf S1 $N; done
# V1: main without the static import
sed -i '' "s|^import '@khmyznikov/pwa-install'$|// probe: no static import|" $MB
grep -q "probe: no static import" $MB || echo "V1 sed failed"
for pf in macos linux; do $P/series.sh main-no-import $pf S1 $N; done
git checkout -q -- .
# V2: feature code on main (WIP)
git switch -q probe/feat-281-on-main
for pf in macos linux; do $P/series.sh I $pf S1 $N; $P/series.sh I $pf S2 $N; done
# V3: feature code + manual-apple
sed -i '' 's|            manifest-url="/manifest.json"|            manual-apple\n            manifest-url="/manifest.json"|' $MB
grep -q "manual-apple" $MB || echo "V3 sed failed"
for pf in macos linux; do $P/series.sh I+M $pf S1 $N; $P/series.sh I+M $pf S2 $N; done
git checkout -q -- .
echo matrix-done
