#!/usr/bin/env bash
# Runs seed + benchmark for each data scale, with the operation log off and on.
# Usage: PERF_DATABASE_URL=postgres://perf:perf@127.0.0.1:55433/perf scripts/perf/run-tiers.sh <output-folder> [tier...]
# PERF_LOG_MODES="off" measures only with the operation log off.
# Tier: name:operations:buckets (default: 1k:1000:20 10k:10000:20 100k:100000:20 1m:1000000:20 b200:10000:200)
set -euo pipefail
out="${1:?output folder}"; shift || true
tiers=("$@"); [ ${#tiers[@]} -gt 0 ] || tiers=(1k:1000:20 10k:10000:20 100k:100000:20 1m:1000000:20 b200:10000:200)
mkdir -p "$out"
cd "$(dirname "$0")/../.."
first=true
for spec in "${tiers[@]}"; do
  IFS=: read -r name ops buckets <<<"$spec"
  echo "### tier $name ($ops operations, $buckets buckets) $(date +%T)"
  extra=--only-heavy; $first && extra=""   # the first round creates the background and empty users
  npx tsx scripts/perf/seed.mts --ops="$ops" --buckets="$buckets" $extra > "$out/session-$name.json" 2> "$out/seed-$name.log"
  tail -2 "$out/seed-$name.log"
  first=false
  for mode in ${PERF_LOG_MODES:-off on}; do
    if [ "$mode" = off ]; then flags="--iterations=20 --route-budget-ms=12000 --skip-reset"; else flags="--iterations=40 --route-budget-ms=20000"; fi
    npx tsx scripts/perf/bench.mts --session="$out/session-$name.json" --tier="$name" --log="$mode" $flags --out="$out/bench-$name-$mode.json" 2> "$out/bench-$name-$mode.log" || echo "bench $mode failed"
  done
  # table statistics for the plan analysis
  docker exec ws-perf-db psql -U perf -d perf -Atc "select pg_size_pretty(pg_database_size('perf'))" > "$out/dbsize-$name.txt" || true
done
echo "### done $(date +%T)"
