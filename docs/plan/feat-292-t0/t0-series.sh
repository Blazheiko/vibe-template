#!/bin/zsh
# feat-292 T0: one series of the WebKit probe (t0-probe.spec.mjs).
#
# Usage: t0-series.sh <variant> <platform: macos|linux> <grep: S1|S3|S> <repeat>
#
# Env:
#   WT        checkout to run in (default: the repository root); a worktree on the commit under test
#   OUT_DIR   where the JSONL lines go (default: this directory)
#   PROBE     the probe spec (default: t0-probe.spec.mjs; T6 uses ../feat-292-t6/t6-probe.spec.mjs)
#
# The mock project only picks up mock/**/*.spec.ts, so the probe is copied in as
# e2e/mock/zz-feat292-t0-probe.spec.ts and removed after the series. Playwright does not
# type-check, so the plain JavaScript runs as is.
#
# linux: the browser runs in Docker and the test runner stays on the host (macOS node_modules do
# not work in a Linux container). Start the browser server once:
#   docker run -d --name pw-feat281 --init --ipc=host -p 127.0.0.1:3911:3911 \
#     mcr.microsoft.com/playwright:v1.64.1-noble \
#     /bin/sh -c 'npx -y playwright@1.64.1 run-server --port 3911 --host 0.0.0.0'
# The runner connects with PW_TEST_CONNECT_WS_ENDPOINT, and PW_TEST_CONNECT_EXPOSE_NETWORK
# lets the container's browser reach the mock server on the host's localhost.
set -u
HERE=${0:A:h}
WT=${WT:-$(git -C "$HERE" rev-parse --show-toplevel)}
OUT_DIR=${OUT_DIR:-$HERE}
FE=$WT/packages/frontend
variant=$1 platform=$2 grep=$3 repeat=$4

cp "${PROBE:-$HERE/t0-probe.spec.mjs}" "$FE/e2e/mock/zz-feat292-t0-probe.spec.ts"
cd "$FE"
load() { uptime | sed 's/.*load averages*: //' }
echo "{\"series\":\"$variant $platform $grep x$repeat\",\"head\":\"$(git rev-parse --short HEAD)\",\"loadBefore\":\"$(load)\"}" \
    >> "$OUT_DIR/t0-series-log.jsonl"
if [ "$platform" = linux ]; then
    export PW_TEST_CONNECT_WS_ENDPOINT=ws://127.0.0.1:3911/ PW_TEST_CONNECT_EXPOSE_NETWORK='<loopback>'
fi
PROBE_OUT=$OUT_DIR/t0-results.jsonl PROBE_VARIANT=$variant PROBE_PLATFORM=$platform \
    npx playwright test --project=mock e2e/mock/zz-feat292-t0-probe.spec.ts -g "$grep" \
    --repeat-each "$repeat" --retries=0 --workers=1 --reporter=dot \
    > "$OUT_DIR/last-run-$variant-$platform-$grep.log" 2>&1
code=$?
echo "{\"series\":\"$variant $platform $grep x$repeat\",\"exit\":$code,\"loadAfter\":\"$(load)\"}" \
    >> "$OUT_DIR/t0-series-log.jsonl"
rm -f "$FE/e2e/mock/zz-feat292-t0-probe.spec.ts"
