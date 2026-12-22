#!/bin/bash
# Gedaechtnis-Sync (#665): haelt Claudes Gedaechtnis-Ordner ueber ein privates
# Git-Repo zwischen mehreren Macs gleich. SessionStart: pull. SessionEnd: commit+push.
#
# Warum: zwei Rechner (zuhause / Laden). Was Claude auf dem einen lernt, muss der
# andere kennen, sonst graebt er dieselbe Falle neu aus. Cloud-Ordner scheiden
# aus (docs/MULTI_MAC_WORKFLOW.md), deshalb Git. Der Ordner ist zugleich der
# Obsidian-Vault. Codex ruft dasselbe Skript ueber
# `npm run gedaechtnis:sync -- pull|push` auf (dort mit --streng).
#
# Bis 2026-09-30 lief push nach jeder Antwort (Stop) und kopierte zusaetzlich
# CLAUDE.md, AGENTS.md, Lessons und Skills nach <vault>/Projektwissen/. Die Kopie
# war eine zweite, oft veraltete Regelquelle; Regeln stehen nur im Repository.
#
# Bis 2026-10-24 leitete das Skript den Ordner aus dem Sitzungsordner ab. In
# einem Worktree (der Normalfall, AGENTS.md "Eine Aufgabe = eine Arbeitskopie")
# ergab das einen Ordner, den es nicht gibt - der Sync tat still nichts, fuer
# Claude wie fuer Codex. Jetzt zaehlt immer der Hauptcheckout des Repositorys.
#
# Regeln:
#   - Als Hook nie blockieren: Exit 0, ein Fehler steht als eine Zeile auf stderr.
#   - --streng (npm run gedaechtnis:sync): Fehler und fehlender Ordner mit Exit 1,
#     damit ein Aufrufer sieht, dass nichts synchronisiert wurde.
#   - Ordner ohne .git oder ohne origin: nichts tun (Sync ist eine Zugabe).
#   - Konflikte: nie eine Seite pauschal gewinnen lassen (frueher checkout --theirs,
#     das beim Rebase die EIGENE Fassung nimmt und die fremde Datei still verwarf -
#     v. a. MEMORY.md, in die viele Sitzungen je eine Zeile schreiben). Stattdessen
#     nur fuer den Index MEMORY.md ein Union-Merge (beide Zeilenlisten bleiben, Regel in
#     .git/info/attributes des Vaults, der Vault-Inhalt bleibt unveraendert).
#     Jeder andere Konflikt (Notiz mit Kopfdaten, Binaerdatei, geloescht gegen
#     geaendert): Rebase abbrechen,
#     nichts verwerfen, lokal committet lassen, melden.
#   - Sichtbarkeit: nach pull/push wird der Abstand zu origin/main geprueft; liegt der
#     Vault vor oder hinter dem Fernstand, steht eine Zeile da (beim pull auf stdout
#     = im Sitzungskontext). Sauberer, aktueller Stand: keine Ausgabe.
#   - Sperre: Sperrordner mit Prozessnummer in .git des Vaults (verwaist erst, wenn
#     aelter als 5 Minuten und der Besitzer nicht mehr laeuft),
#     damit zwei gleichzeitige Laeufe sich nicht in die Quere kommen. Besitzer ist,
#     wer die pid-Datei exklusiv angelegt hat (nimm_sperre), nicht wessen mkdir gelang.
#   - Aufruf: gedaechtnis-sync.sh [--streng] pull|push [ordner]. Ordner-Standard ist
#     der Gedaechtnis-Ordner des Hauptcheckouts unter ~/.claude/projects.
set -u
STRENG=0
if [ "${1:-}" = "--streng" ]; then STRENG=1; shift; fi
MODUS="${1:-}"

case "$MODUS" in pull|push) ;; *) echo "Aufruf: gedaechtnis-sync.sh [--streng] pull|push [ordner]" >&2; exit 2 ;; esac

melde() {
  echo "Gedaechtnis-Sync ($MODUS): $1" >&2
  [ "$STRENG" = 1 ] && exit 1
  # Beim Sitzungsstart landet stdout im Kontext: die Sitzung weiss dann, dass ihr Gedaechtnis alt sein kann.
  [ "$MODUS" = pull ] && echo "Hinweis: Gedaechtnis-Sync ($MODUS): $1"
  exit 0
}

# Warnung ohne Abbruch (Exit bleibt unveraendert): stderr, beim pull zusaetzlich stdout.
warne() {
  echo "Gedaechtnis-Sync ($MODUS): $1" >&2
  [ "$MODUS" = pull ] && echo "Hinweis: Gedaechtnis-Sync ($MODUS): $1"
  return 0
}

# Abstand zu origin/main: meldet nur, wenn er nicht 0/0 ist (sonst kein Kontextverbrauch).
pruefe_abstand() {
  local zahlen vor hinter
  zahlen=$(git rev-list --left-right --count HEAD...origin/main 2>/dev/null) || return 0
  vor=${zahlen%%[[:space:]]*}; hinter=${zahlen##*[[:space:]]}
  if [ "${vor:-0}" -gt 0 ] || [ "${hinter:-0}" -gt 0 ]; then
    warne "Gedaechtnis-Ordner ist $vor Commit(s) vor und $hinter hinter origin/main."
  fi
}

# Hauptcheckout: Elternordner des gemeinsamen .git-Verzeichnisses, gleich fuer
# alle Worktrees. Ausserhalb eines Repositorys bleibt der angegebene Ordner.
hauptcheckout() {
  local start="$1" common
  common=$(git -C "$start" rev-parse --path-format=absolute --git-common-dir 2>/dev/null) || { printf '%s' "$start"; return; }
  dirname "$common"
}

# $CLAUDE_PROJECT_DIR nur, wenn er auf eine Arbeitskopie dieses Repositorys zeigt
# (dort liegt dieser Hook); sonst (Sitzung ausserhalb oder in einem anderen
# Repository gestartet, w-517) das Repository dieses Skripts.
START="${CLAUDE_PROJECT_DIR:-}"
[ -n "$START" ] && [ -f "$START/.claude/hooks/gedaechtnis-sync.sh" ] || START="$(cd "$(dirname "$0")/../.." && pwd)"
PROJEKT="$(hauptcheckout "$START")"
STANDARD="$HOME/.claude/projects/$(printf '%s' "$PROJEKT" | sed 's#/#-#g')/memory"
ORDNER="${2:-${TP_GEDAECHTNIS_DIR:-$STANDARD}}"

if [ ! -d "$ORDNER" ]; then
  [ "$STRENG" = 1 ] && melde "Ordner fehlt: $ORDNER"
  exit 0
fi
[ -d "$ORDNER/.git" ] || exit 0
cd "$ORDNER" || melde "Ordner nicht lesbar: $ORDNER"
git remote get-url origin >/dev/null 2>&1 || exit 0

# Union-Merge nur fuer den Index MEMORY.md: eine reine Zeilenliste, bei der im
# Konflikt beide Seiten bleiben duerfen. Notizen mit Kopfdaten (z. B.
# `status: in-arbeit` gegen `status: fertig`) bekaemen sonst doppelte Felder,
# und der Uebergabe-Parser naehme das falsche (Codex-Review #2581). Dort bricht
# der Rebase ab, nichts wird verworfen.
# Nur lokale Einstellung (.git/info/attributes), kein Eingriff in den Vault-Inhalt.
GITDIR=$(git rev-parse --absolute-git-dir 2>/dev/null) || melde "Git-Verzeichnis nicht lesbar: $ORDNER"
mkdir -p "$GITDIR/info" 2>/dev/null

# Sperre gegen zwei gleichzeitige Laeufe, Wartezeit ca. 10 s. Die Sperre traegt
# die Prozessnummer ihres Besitzers. Verwaist ist sie erst, wenn sie aelter als
# 5 Minuten ist UND dieser Prozess nicht mehr laeuft - ein langer Netzaufruf
# verliert seine Sperre also nicht (Codex-Review #2581).
SPERRE="$GITDIR/gedaechtnis-sync.lock"
# Die Uebernahme einer verwaisten Sperre laeuft selbst unter einer zweiten,
# kurzen Sperre, und Alter und Besitzer werden erst DARIN geprueft. Sonst
# loescht ein zweiter Starter mit veraltetem Pruefergebnis die frische Sperre
# des ersten (Codex-Review #2581, Runde 2). Bleibt die Uebernahme-Sperre selbst
# liegen (Prozess mittendrin beendet), wird nichts geraten: Meldung, kein Sync.
UEBERNAHME="$SPERRE.uebernahme"
# Sperrordner nehmen. `mkdir` allein entscheidet den Besitz nicht: unter Ubuntu
# 26.04 (uutils coreutils 0.10, auch der CI-Runner) melden zwei gleichzeitige
# `mkdir` auf denselben Ordner beide Erfolg. Dann hielten zwei Laeufe die Sperre
# und stiessen an .git/index.lock zusammen ("git add/commit fehlgeschlagen",
# CI 2026-12-22). Den Besitz entscheidet deshalb die pid-Datei, die die Shell
# selbst exklusiv anlegt (noclobber = O_EXCL) - unabhaengig von den Systemwerkzeugen.
nimm_sperre() {
  mkdir "$1" 2>/dev/null || return 1
  ( set -o noclobber; echo "$$" > "$1/pid" ) 2>/dev/null
}
if [ -d "$SPERRE" ] && [ -n "$(find "$SPERRE" -maxdepth 0 -mmin +5 2>/dev/null)" ]; then
  if nimm_sperre "$UEBERNAHME"; then
    if [ -d "$SPERRE" ] && [ -n "$(find "$SPERRE" -maxdepth 0 -mmin +5 2>/dev/null)" ]; then
      BESITZER=$(cat "$SPERRE/pid" 2>/dev/null)
      case "$BESITZER" in ''|*[!0-9]*) BESITZER='' ;; esac
      if [ -z "$BESITZER" ] || ! kill -0 "$BESITZER" 2>/dev/null; then
        rm -f "$SPERRE/pid" 2>/dev/null
        rmdir "$SPERRE" 2>/dev/null
      fi
    fi
    rm -f "$UEBERNAHME/pid" 2>/dev/null
    rmdir "$UEBERNAHME" 2>/dev/null
  elif [ -n "$(find "$UEBERNAHME" -maxdepth 0 -mmin +5 2>/dev/null)" ]; then
    melde "liegengebliebene Uebernahme-Sperre $UEBERNAHME - nichts veraendert. Laeuft kein Sync mehr: Ordner von Hand entfernen."
  fi
fi
SPERRE_MEINE=0
for _ in 1 2 3 4 5 6 7 8 9 10; do
  if nimm_sperre "$SPERRE"; then SPERRE_MEINE=1; break; fi
  sleep 1
done
[ "$SPERRE_MEINE" = 1 ] || melde "anderer Sync-Lauf aktiv (Sperre $SPERRE) - nichts veraendert, naechster Lauf holt es nach."
# Nur die eigene Sperre freigeben.
trap 'if [ "$(cat "$SPERRE/pid" 2>/dev/null)" = "$$" ]; then rm -f "$SPERRE/pid" 2>/dev/null; rmdir "$SPERRE" 2>/dev/null; fi' EXIT

# Merge-Regel erst jetzt, unter der Sperre, eintragen: zwei Starter wuerden sich
# sonst beim Umschreiben der Datei gegenseitig Regeln loeschen (Codex-Review #2581, Runde 3).
ATTR="$GITDIR/info/attributes"
if grep -qxF '*.md merge=union' "$ATTR" 2>/dev/null; then
  grep -vxF '*.md merge=union' "$ATTR" > "$ATTR.neu" 2>/dev/null; mv "$ATTR.neu" "$ATTR" 2>/dev/null
fi
if ! grep -qxF '/MEMORY.md merge=union' "$ATTR" 2>/dev/null; then
  # Endet die Datei ohne Zeilenumbruch, klebte die Regel sonst an der letzten Zeile
  # und Git verwuerfe beide (Codex-Review #2581, Runde 4).
  if [ -s "$ATTR" ] && [ -n "$(tail -c 1 "$ATTR" 2>/dev/null)" ]; then echo >> "$ATTR" 2>/dev/null; fi
  echo '/MEMORY.md merge=union' >> "$ATTR" 2>/dev/null
fi

case "$MODUS" in
  pull)
    if ! git pull -q --rebase --autostash origin main >/dev/null 2>&1; then
      git rebase --abort >/dev/null 2>&1
      melde "pull fehlgeschlagen (kein Netz oder Konflikt) - lokaler Stand bleibt, Fernstand nicht geholt."
    fi
    pruefe_abstand
    ;;
  push)
    # Jeder Schritt wird geprueft: sonst schob push den alten Stand erfolgreich
    # hoch, waehrend die neuen Notizen ungesichert blieben (Codex-Review #1669).
    git add -A >/dev/null 2>&1 || melde "git add fehlgeschlagen - neue Notizen nicht gesichert."
    if ! git diff --cached --quiet; then
      git commit -q -m "Gedaechtnis $(hostname -s) $(date +%Y-%m-%d_%H:%M)" >/dev/null 2>&1 \
        || melde "commit fehlgeschlagen - neue Notizen nicht gesichert."
    fi
    # Nur bei einem Konflikt laeuft ein Rebase; ohne Netz scheitert gleich der push unten.
    if ! git pull -q --rebase origin main >/dev/null 2>&1 && [ -d "$(git rev-parse --git-path rebase-merge)" ]; then
      # Konflikte im Index MEMORY.md hat der Union-Merge schon geloest; was hier noch
      # steht (Notiz mit Kopfdaten, Binaerdatei, geloescht gegen geaendert), wird nie
      # pauschal entschieden:
      # Rebase abbrechen, beide Staende bleiben (lokal committet / auf origin).
      git rebase --abort >/dev/null 2>&1
      melde "Konflikt mit dem Fernstand nicht loesbar (z. B. dieselbe Notiz auf beiden Rechnern geaendert) - lokal committet, nicht gepusht, nichts verworfen. Von Hand zusammenfuehren: $ORDNER"
    fi
    git push -q origin main >/dev/null 2>&1 \
      || melde "push fehlgeschlagen - Notizen sind lokal committet, aber nicht auf dem anderen Rechner."
    git fetch -q origin main >/dev/null 2>&1
    pruefe_abstand
    ;;
esac
exit 0
