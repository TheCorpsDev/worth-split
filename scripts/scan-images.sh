#!/usr/bin/env bash
# Cerca con Trivy le falle gravi (HIGH e CRITICAL) che si possono già correggere nelle immagini di
# produzione, già scaricate. I registri delle azioni sono pubblici, quindi stampa solo i conteggi:
# l'elenco si legge lanciandolo a mano con --details.
#
#   bash scripts/scan-images.sh [--details] [--database IN_PRODUZIONE ATTUALE] [NOME=IMMAGINE ...]
#
# Esce con 1 se c'è qualcosa da correggere, con 2 se un controllo non è riuscito.
set -euo pipefail

# Fissata per impronta, e mai con l'azione già pronta: nel marzo 2026 le sue versioni furono
# sostituite con altre che rubavano le chiavi. Qui Trivy legge un file, senza chiavi né Docker.
TRIVY_IMAGE='aquasec/trivy:0.77.0@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36'

work=$(mktemp -d)
trap 'rm -rf "${work:?}"' EXIT
mkdir "$work/tmp"
details=
found=
broken=

report() {
  local level=$1 text=$2
  if [ "$level" = error ] && [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::error::$text"; else echo "$text"; fi
  [ -z "${GITHUB_STEP_SUMMARY:-}" ] || echo "- $text" >> "$GITHUB_STEP_SUMMARY"
}

scan_failed() {
  broken=1
  report error "$1: the scan did not work, so nothing is known about this image."
}

show() {
  [ -z "$details" ] || sed 's/^/    /' "$1"
}

# Scrive in NOME.list una riga per falla: codice, pacchetto, gravità.
scan() {
  local name=$1 image=$2
  docker save "$image" -o "$work/image.tar" || return 1
  docker run --rm --quiet --read-only --cap-drop ALL --security-opt no-new-privileges \
    --user "$(id -u):$(id -g)" -e TMPDIR=/work/tmp -v "$work:/work" "$TRIVY_IMAGE" \
    image --quiet --input /work/image.tar --cache-dir /work/cache --scanners vuln \
    --severity HIGH,CRITICAL --ignore-unfixed --format json --output "/work/$name.json" || return 1
  # Senza i pacchetti del sistema l'immagine non è stata letta: non vale come «nessuna falla».
  jq -e 'any(.Results[]?; .Class == "os-pkgs")' "$work/$name.json" > /dev/null || return 1
  jq -r '.Results[].Vulnerabilities[]? | "\(.VulnerabilityID) \(.PkgName) \(.Severity)"' "$work/$name.json" |
    LC_ALL=C sort -u > "$work/$name.list"
}

check_app() {
  local name=$1 image=$2 count
  scan "$name" "$image" || { scan_failed "$name"; return; }
  count=$(wc -l < "$work/$name.list")
  if [ "$count" -eq 0 ]; then report info "$name: no serious vulnerability to fix."; return; fi
  found=1
  report error "$name: $count serious vulnerabilities already have a fix. Publish the images again; if they stay, update the dependency."
  show "$work/$name.list"
}

postgres_version() {
  docker image inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$1" | sed -n 's/^PG_VERSION=//p'
}

# L'immagine ufficiale ha sempre qualche falla che può correggere solo chi la pubblica: conta quello
# che sparirebbe aggiornando. Trivy non riconosce PostgreSQL, quindi la versione si confronta a parte.
check_database() {
  local running=$1 current=$2 running_version current_version count
  running_version=$(postgres_version "$running") && current_version=$(postgres_version "$current") &&
    [ -n "$running_version" ] && [ -n "$current_version" ] || { scan_failed database; return; }
  if ! scan running "$running" || ! scan current "$current"; then scan_failed database; return; fi
  LC_ALL=C comm -23 "$work/running.list" "$work/current.list" > "$work/fixed.list"
  count=$(wc -l < "$work/fixed.list")
  if [ "$running_version" = "$current_version" ] && [ "$count" -eq 0 ]; then
    report info 'database: up to date.'
    return
  fi
  found=1
  report error "database: update it on the server (PostgreSQL $running_version, now $current_version; $count serious vulnerabilities fixed)."
  show "$work/fixed.list"
}

while [ $# -gt 0 ]; do
  case $1 in
    --details) details=1; shift ;;
    --database) check_database "${2:?}" "${3:?}"; shift 3 ;;
    *=*) check_app "${1%%=*}" "${1#*=}"; shift ;;
    *) echo "Unknown argument: $1" >&2; exit 2 ;;
  esac
done

[ -z "$broken" ] || exit 2
[ -z "$found" ] || exit 1
