#!/bin/zsh
# Usage: series.sh <variant> <platform: macos|linux> <scenario-grep: S1|S2|S> <repeat>
# Phase A as it ran (paths replaced by $PROBE_DIR / $REPO); kept as a record, superseded by ../t0-*.sh.
set -u
P=$PROBE_DIR
FE=$REPO/.claude/worktrees/feat-281-probe/packages/frontend
cp $P/zz-feat281-probe.spec.ts $FE/e2e/mock/zz-feat281-probe.spec.ts
cd $FE
echo "{\"series\":\"$1 $2 $3 x$4\",\"load\":\"$(uptime | sed 's/.*load averages: //')\",\"head\":\"$(git rev-parse --short HEAD)\"}" >> $P/series-log.jsonl
EXTRA=()
if [ "$2" = linux ]; then export PW_TEST_CONNECT_WS_ENDPOINT=ws://127.0.0.1:3911/ PW_TEST_CONNECT_EXPOSE_NETWORK='<loopback>'; fi
PROBE_OUT=$P/results.jsonl PROBE_VARIANT=$1 PROBE_PLATFORM=$2 \
  npx playwright test --project=mock e2e/mock/zz-feat281-probe.spec.ts -g "$3" \
  --repeat-each $4 --retries=0 --workers=1 --reporter=dot > $P/last-run-$1-$2-$3.log 2>&1
echo "exit $?"
rm -f $FE/e2e/mock/zz-feat281-probe.spec.ts
