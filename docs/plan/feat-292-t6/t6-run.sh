#!/bin/zsh
# feat-292 T6: WebKit series S1, S2, S3 on the final code, 30 runs each, macOS then Linux Docker.
# Usage: t6-run.sh   (from any directory; the checkout is this script's repository)
set -u
HERE=${0:A:h}
export PROBE=$HERE/t6-probe.spec.mjs OUT_DIR=$HERE
for pf in macos linux; do
    "$HERE/../feat-292-t0/t0-series.sh" feat-292 "$pf" S "${N:-30}"
done
echo t6-done
