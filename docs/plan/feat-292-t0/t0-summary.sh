#!/bin/zsh
# feat-292 T0: counts per variant, platform, scenario and category.
# Usage: t0-summary.sh [results.jsonl]  (default: t0-results.jsonl next to this script)
HERE=${0:A:h}
jq -r '[.variant, .platform, .scenario, .category] | @tsv' "${1:-$HERE/t0-results.jsonl}" |
    sort | uniq -c | awk '{ printf "%-16s %-6s %-3s %-22s %3d\n", $2, $3, $4, $5, $1 }'
