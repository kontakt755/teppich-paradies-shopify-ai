#!/usr/bin/env bash
# Richtet den Mac-Dienst net.teppich-paradies.ki-bruecke ein (Bruecke Codex -> Claude, scripts/ki-bruecke.mjs).
#
#   bash operations/scripts/ki-bruecke-einrichten.sh              einrichten und starten
#   bash operations/scripts/ki-bruecke-einrichten.sh --entfernen  Dienst entfernen
#   bash operations/scripts/ki-bruecke-einrichten.sh --neu        Dienst neu starten (nach Aenderung am Skript)
#
# Der Dienst zeigt auf den Hauptcheckout (der steht losgeloest auf origin/main). Er startet bei der
# Anmeldung am Mac (RunAtLoad) und nach einem Absturz (KeepAlive). Kein sudo, nur ~/Library/LaunchAgents.
set -euo pipefail

LABEL="net.teppich-paradies.ki-bruecke"
ZIEL="${HOME}/Library/LaunchAgents/${LABEL}.plist"
DOMAIN="gui/$(id -u)"

if [[ "${1:-}" == "--entfernen" ]]; then
  launchctl bootout "${DOMAIN}/${LABEL}" 2>/dev/null || true
  rm -f "${ZIEL}"
  echo "Entfernt: ${LABEL}"
  exit 0
fi
if [[ "${1:-}" == "--neu" ]]; then
  launchctl kickstart -k "${DOMAIN}/${LABEL}"
  echo "Neu gestartet: ${LABEL}"
  exit 0
fi
if [[ "$#" -gt 0 ]]; then
  echo "Aufruf: bash operations/scripts/ki-bruecke-einrichten.sh [--entfernen | --neu]" >&2
  exit 2
fi

HIER="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
GEMEINSAM="$(git -C "${HIER}" rev-parse --path-format=absolute --git-common-dir)"
REPO="$(dirname "${GEMEINSAM}")"
if [[ ! -f "${REPO}/scripts/ki-bruecke.mjs" ]]; then
  echo "scripts/ki-bruecke.mjs fehlt im Hauptcheckout ${REPO} - erst main dort nachziehen: git -C ${REPO} fetch origin && git -C ${REPO} checkout --detach origin/main" >&2
  exit 1
fi
NODE="$(command -v node)"
[[ -x "${NODE}" ]] || { echo "node nicht gefunden" >&2; exit 1; }

mkdir -p "${HOME}/Library/LaunchAgents" "${HOME}/Library/Logs"
sed -e "s|__NODE_PFAD__|${NODE}|g" -e "s|__NODE_DIR__|$(dirname "${NODE}")|g" -e "s|__REPO_PFAD__|${REPO}|g" -e "s|__HOME__|${HOME}|g" \
  "${HIER}/operations/launchagents/${LABEL}.plist.vorlage" > "${ZIEL}"
plutil -lint "${ZIEL}" >/dev/null
chmod 644 "${ZIEL}"

launchctl bootout "${DOMAIN}/${LABEL}" 2>/dev/null || true
launchctl bootstrap "${DOMAIN}" "${ZIEL}"
launchctl kickstart -k "${DOMAIN}/${LABEL}"
echo "Eingerichtet: ${LABEL} (Repository ${REPO}). Pruefen: npm run -s ki:bruecke -- pruefen · Log: ~/Library/Logs/teppich-paradies-ki-bruecke.log"
