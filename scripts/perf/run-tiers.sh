#!/usr/bin/env bash
# Esegue seed + benchmark per ogni scala di dati, con log operazioni spento e acceso.
# Uso: PERF_DATABASE_URL=postgres://perf:perf@127.0.0.1:55433/perf scripts/perf/run-tiers.sh <cartella-output> [tier...]
# PERF_LOG_MODES="off" per misurare solo con il log operazioni spento.
# Tier: nome:operazioni:bucket (default: 1k:1000:20 10k:10000:20 100k:100000:20 1m:1000000:20 b200:10000:200)
set -euo pipefail
out="${1:?cartella di output}"; shift || true
tiers=("$@"); [ ${#tiers[@]} -gt 0 ] || tiers=(1k:1000:20 10k:10000:20 100k:100000:20 1m:1000000:20 b200:10000:200)
mkdir -p "$out"
cd "$(dirname "$0")/../.."
first=true
for spec in "${tiers[@]}"; do
  IFS=: read -r name ops buckets <<<"$spec"
  echo "### tier $name ($ops operazioni, $buckets bucket) $(date +%T)"
  extra=--only-heavy; $first && extra=""   # il primo giro crea utenti di sfondo e utenti vuoti
  npx tsx scripts/perf/seed.mts --ops="$ops" --buckets="$buckets" $extra > "$out/session-$name.json" 2> "$out/seed-$name.log"
  tail -2 "$out/seed-$name.log"
  first=false
  for mode in ${PERF_LOG_MODES:-off on}; do
    if [ "$mode" = off ]; then flags="--iterations=20 --route-budget-ms=12000 --skip-reset"; else flags="--iterations=40 --route-budget-ms=20000"; fi
    npx tsx scripts/perf/bench.mts --session="$out/session-$name.json" --tier="$name" --log="$mode" $flags --out="$out/bench-$name-$mode.json" 2> "$out/bench-$name-$mode.log" || echo "bench $mode fallito"
  done
  # statistiche di tabella per l'analisi dei piani
  docker exec ws-perf-db psql -U perf -d perf -Atc "select pg_size_pretty(pg_database_size('perf'))" > "$out/dbsize-$name.txt" || true
done
echo "### finito $(date +%T)"
