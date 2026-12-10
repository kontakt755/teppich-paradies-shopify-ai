#!/bin/bash
# SessionStart-Hook: macht eine frische Remote-Session arbeitsfaehig und zeigt
# den Projektzustand, statt ihn jede Sitzung neu herleiten zu lassen.
set -euo pipefail

# Immer das Repository, aus dem dieses Skript stammt: $CLAUDE_PROJECT_DIR zeigt
# bei Sitzungen, die ausserhalb starten, auf einen fremden Ordner (w-517).
# Der Arbeitsordner der Sitzung wird vorher gemerkt: der Auftragsstand unten
# gehoert zur Arbeitskopie der Sitzung, nicht zum Ordner dieses Skripts.
SITZUNGSORDNER="${CLAUDE_PROJECT_DIR:-$PWD}"
cd "$(dirname "$0")/../.."
WURZEL="$PWD"

# Hauptcheckout (losgeloest, sauber) still auf origin/main nachziehen; in
# Worktrees, auf Branches und ohne Netz passiert nichts. Details im Skript.
bash .claude/hooks/hauptcheckout-nachziehen.sh >/dev/null 2>&1 || true

# Laeuft IMMER, auch lokal: am 2026-09-04 lag ein Checkout unter iCloud-
# synchronisiertem ~/Documents, was Git-Sperren mit der Cloud-Synchronisation
# kollidieren liess (minutenlange Haenger, am Ende eine beschaedigte
# Git-Objektdatenbank). Warnt frueh, bevor irgendein Git-Befehl laeuft.
if ! node qa/run-sync-path-guard.mjs; then
  echo ""
  echo "  Diese Sitzung arbeitet trotzdem weiter, aber Git-Befehle koennen"
  echo "  haengen oder die Objektdatenbank beschaedigen. Checkout verschieben,"
  echo "  sobald moeglich."
  echo ""
fi

# Laeuft IMMER: Zustand des Control Centers (docs/ai-dashboard/issues.json). Jede
# Session sieht damit offene Arbeit, Blocker und Freigaben, bevor sie den ersten
# Befehl tippt - und weiss, dass eigene Arbeit ueber `npm run task` als Aufgabe
# gefuehrt wird. Die Datei ist seit 2026-09-30 nicht mehr im Git (vorher
# committete ein Workflow sie alle 30 Minuten auf main): fehlt sie oder ist sie
# aelter als eine Stunde, wird sie im Hintergrund per gh neu erzeugt (~8 s), ohne
# den Sitzungsstart aufzuhalten. Die Kurzfassung zeigt den vorhandenen Stand.
# Issue-Titel zeigt sie nur von Repo-Mitgliedern (das Repo ist oeffentlich);
# fehlt der Datei die Herkunftsangabe (author_association, alter Stand), wird
# sie ebenfalls neu erzeugt.
DATEN=docs/ai-dashboard/issues.json
if command -v gh >/dev/null 2>&1 && { [ ! -f "$DATEN" ] || [ -n "$(find "$DATEN" -mmin +60 2>/dev/null)" ] || ! grep -q '"author_association"' "$DATEN" 2>/dev/null; }; then
  (node scripts/build-dashboard-data.mjs >/dev/null 2>&1 &)
fi
node scripts/dashboard-brief.mjs 2>/dev/null | sed 's/^/  /' || true

# Laeuft IMMER: offene Uebergaben an Claude aus dem gemeinsamen Vault
# (Zusammenarbeit/Aufgaben/). Eine Uebergabedatei startet keine Sitzung; bis
# 2026-10-24 musste der Benutzer den Auftrag deshalb in einen Chat kopieren,
# einer lag so vier Tage offen. Ohne offene Uebergabe bleibt die Zeile weg.
node scripts/uebergaben.mjs --an claude --kurz 2>/dev/null | sed 's/^/  /' || true

# Laeuft IMMER, auch nach einer Kompaktierung (SessionStart hat keinen Matcher):
# der Auftragsstand dieser Sitzung bzw. dieser Arbeitskopie - Ziel, Erledigtes,
# naechster Schritt, schon erteilte Freigaben. Ohne laufenden Auftrag bleibt es
# still. Bis 2026-12-03 kam nach einer Kompaktierung nur der Kurzbrief oben
# zurueck, und 45 % der Sitzungen endeten mit "Offen: ..." (Audit, Nr. 4).
(cd "$SITZUNGSORDNER" 2>/dev/null && node "$WURZEL/scripts/auftragsstand.mjs" zeigen --kurz 2>/dev/null | sed 's/^/  /') || true

# Lokal laeuft die Umgebung ohnehin; der Rest des Hooks ist fuer Claude Code on the web.
if [ "${CLAUDE_CODE_REMOTE:-}" != "true" ]; then
  exit 0
fi

# npm install statt ci: der Containerzustand wird nach dem Hook zwischen-
# gespeichert, und install nutzt einen vorhandenen node_modules-Stand.
if [ ! -d node_modules ]; then
  npm install --no-audit --no-fund
fi

# godmode-Plugin nur installieren, solange es in settings.json eingeschaltet ist
# (seit 2026-12-03 fuer den Versuch aus, AGENTS.md "Arbeitsmodus").
if grep -q '"godmode@godmode": true' .claude/settings.json 2>/dev/null; then
  bash .claude/hooks/godmode-installieren.sh || true
fi

echo ""
echo "── Projektzustand ──────────────────────────────────────────"

# Die Guards fangen genau die Fehler ab, die hier mehrfach bis in den
# Shop gelangt sind. Der Hook meldet nur die Zusammenfassungszeile.
template_out=""
for guard in liquid schema template live-theme; do
  if out=$(node "qa/run-${guard}-guard.mjs" 2>&1); then
    echo "  ${out##*$'\n'}"
  else
    echo "  FEHLER im ${guard}-guard:"
    echo "$out" | sed 's/^/    /'
  fi
  [ "$guard" = template ] && template_out="$out"
done

# Blockdrift ueber die Kollektions-Templates - die haeufigste stille Ursache
# dafuer, dass Kategorieseiten unterschiedlich aussehen. Die volle Liste
# (eine Zeile je Template) kostete jede Session Kontext, obwohl die
# WARN-Zeilen des Guards bereits nennen, welcher Block wo fehlt.
echo ""
if printf '%s\n' "$template_out" | grep -q 'BLOCK_DRIFT'; then
  echo "  Produktkarten-Bloecke: Drift gemeldet (volle Liste: npm run theme:block list)"
  printf '%s\n' "$template_out" | grep 'BLOCK_DRIFT' | sed 's/^/    /'
else
  echo "  Produktkarten-Bloecke: keine Drift ueber die Templates."
fi

echo ""
echo "  Remote-Session Fehler-Check:"
if [ "${CLAUDE_CODE_REMOTE:-}" = "true" ]; then
  node automation/scripts/create-remote-session-issue.mjs 2>/dev/null | sed 's/^/    /' || true

  echo ""
  echo "  ⚠️  WARNUNG:"
  echo "  Storefront (teppich-paradies.net) ist aus Remote-Sessions per Egress-Policy gesperrt."
  echo "  Lieferanten-Import braucht Zugriff auf den Lieferanten-Shop — funktioniert nur lokal."
  echo "  Browser-Schritte nutze '--static' flag, oder arbeite lokal mit npm run."
else
  echo "  ✓ Lokale Session erkannt — Lieferanten-Import funktioniert"
fi
echo "────────────────────────────────────────────────────────────"
