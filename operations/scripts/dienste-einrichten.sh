#!/usr/bin/env bash
# Richtet die lokalen Dienste des Control Centers auf diesem Mac ein:
#
#   1. Dashboard-Dienst (net.teppich-paradies.dashboard) - Plist liegt schon
#      unter ~/Library/LaunchAgents, dieses Skript laedt ihn nur (falls noetig).
#   2. Sync-Dienst (net.teppich-paradies.sync) - Vorlage unter
#      operations/launchagents/net.teppich-paradies.sync.plist.vorlage;
#      dieses Skript fuellt die Platzhalter (__HOME__, __REPO_PFAD__,
#      __NODE_PFAD__) und installiert das Ergebnis.
#
#   bash operations/scripts/dienste-einrichten.sh
#   bash operations/scripts/dienste-einrichten.sh --nur-sicherung
#   bash operations/scripts/dienste-einrichten.sh --nur-nachziehen
#   bash operations/scripts/dienste-einrichten.sh --routinen
#   bash operations/scripts/dienste-einrichten.sh --postfach-entwuerfe
#   bash operations/scripts/dienste-einrichten.sh --gel-diesel
#   bash operations/scripts/dienste-einrichten.sh --sammeldatei
#   bash operations/scripts/dienste-einrichten.sh --bank-abruf
#   bash operations/scripts/dienste-einrichten.sh --mail-entwuerfe
#   bash operations/scripts/dienste-einrichten.sh --zugaenge
#   bash operations/scripts/dienste-einrichten.sh --abwesenheit
#   bash operations/scripts/dienste-einrichten.sh --postfach-zustellung
#   bash operations/scripts/dienste-einrichten.sh --kettel-whatsapp
#   bash operations/scripts/dienste-einrichten.sh --sendungswaechter
#   bash operations/scripts/dienste-einrichten.sh --whatsapp-dolmetscher
#   bash operations/scripts/dienste-einrichten.sh --sekretaer
#   bash operations/scripts/dienste-einrichten.sh --sekretaer-frage
#   bash operations/scripts/dienste-einrichten.sh --herzschlag
#   bash operations/scripts/dienste-einrichten.sh --stand-datei
#   bash operations/scripts/dienste-einrichten.sh --preisverlauf
#   bash operations/scripts/dienste-einrichten.sh --betriebskennzahlen
#   bash operations/scripts/dienste-einrichten.sh --google-antworten
#   bash operations/scripts/dienste-einrichten.sh --worktrees-aufraeumen
#   bash operations/scripts/dienste-einrichten.sh --erfolgsmeldung
#   bash operations/scripts/dienste-einrichten.sh --fahrten
#
# --erfolgsmeldung laedt die getakteten Dienste neu, deren Plist ueber operations/scripts/dienst-status.mjs startet
# (Liste DIENST_HUELLEN in operations/lib/routinen.mjs): nach jedem Lauf steht dann unter
# ~/teppich-paradies-analyse/routinen/dienste/<name>.json, ob er sauber endete. Erst main nach ~/tp-dashboard
# nachziehen, sonst fehlt die Huelle. Sicherung und Sicherung ausser Haus laufen beim Laden einmal (RunAtLoad).
# Seit 23.12.2026 gehoeren auch Preisverlauf, Betriebskennzahlen und die Shop-Wache dazu (die Shop-Wache hatte
# vorher keine Vorlage im Repository; sie laeuft beim Laden einmal). Social-Takt und -Tageslauf huellt
# social/scripts/dienste-einrichten.sh, die KI-Bruecke schreibt ihr Lebenszeichen nach einem Neustart selbst.
#
# --sekretaer richtet net.teppich-paradies.sekretaer ein: meldet stuendlich (Mo-Sa 7-19 Uhr) den
# Betriebsstand ohne KI per Telegram, ersatzweise Mac-Mitteilung und Datei (operations/scripts/sekretaer.mjs).
# Gehoert nicht zu --routinen. Zugang selbst anlegen: ~/teppich-paradies-analyse/sekretaer/telegram.json (chmod 600).
# Plist zeigt auf ~/tp-dashboard.
#
# --sekretaer-frage richtet den Ersatzdienst net.teppich-paradies.sekretaer-frage ein (Stufe P2 des Telegram-
# Sekretaers): alle 10 Minuten beantwortet Claude offene freie Fragen, falls der Direktstart durch den Abholer
# scheiterte. Kopiert den Auftragstext aus operations/routinen/vorlagen/ (das tut auch --routinen, dort aber ohne
# Dienst), prueft per Werkzeugprobe und laedt dann die Plist. Der Abholer (--sammeldatei) braucht fuer den
# Direktstart die Plist mit AbandonProcessGroup: dort erneut einrichten.
#
# --stand-datei richtet net.teppich-paradies.stand-datei ein: erzeugt stuendlich (Minute 40, rund um die Uhr)
# ohne KI die Stand-Datei STAND.md fuer alle KIs (operations/scripts/stand-datei.mjs): Datei im Gedaechtnis-Vault
# und Kopie im Werkbank-Repository. Nur lesen und schreiben; Schutz gegen Namen, Betraege, Adressen und Tokens.
# Gehoert nicht zu --routinen. Plist zeigt auf ~/tp-dashboard.
#
# --preisverlauf richtet net.teppich-paradies.preisverlauf ein: traegt taeglich um 3:20 ohne KI die Preise aller
# aktiven Varianten in $TP_PRIVAT_DIR/preisverlauf/verlauf.json ein und prueft den Bezugspreis laufender Aktionen
# gegen den niedrigsten Preis der letzten 30 Tage (operations/scripts/preisverlauf.mjs). Nur lesen gegen Shopify.
# Plist zeigt auf ~/tp-dashboard.
#
# --fahrten richtet net.teppich-paradies.fahrten ein: holt taeglich um 9:20 ohne KI und nur lesend die GPS-Fahrten des
# Vortags nach $TP_PRIVAT_DIR/fahrten/ (scripts/paj-fahrten.mjs). Erst einschalten, wenn die Monteure informiert sind.
# Plist zeigt auf ~/tp-dashboard.
#
# --betriebskennzahlen richtet net.teppich-paradies.betriebskennzahlen ein: schreibt taeglich um 6:50 ohne KI eine Zeile mit den
# Betriebskennzahlen (offene Freigaben und ihr Alter, Dienste ok/rot/stumm) nach
# $TP_PRIVAT_DIR/betriebskennzahlen/verlauf.json (operations/scripts/betriebskennzahlen.mjs). Nur lesen. Plist zeigt auf ~/tp-dashboard.
#
# --worktrees-aufraeumen richtet net.teppich-paradies.worktrees-aufraeumen ein: sonntags 4:30 entfernt er ohne KI die
# Arbeitskopien, die gemergt, sauber, seit 24 Stunden ruhig und ohne laufenden Prozess sind (genau `npm run -s
# worktrees:aufraeumen -- --entfernen`, Branches bleiben). Ergebnis in Log und Status
# (operations/scripts/worktrees-aufraeumen-dienst.mjs). Gehoert nicht zu --routinen. Plist zeigt auf ~/tp-dashboard.
#
# --google-antworten richtet net.teppich-paradies.google-antworten ein: Mo-Sa 9:10 und 15:10 neue
# Google-Bewertungen beantworten (Vorpruefung ohne KI, Claude nur zum Formulieren; 1-2 Sterne und
# Vorwuerfe als Entwurf). Ohne API-Zugang meldet er nur "wartet-zugang" im Control Center.
# --sendungswaechter richtet net.teppich-paradies.sendungswaechter ein: Mo-Sa 9:15 und 15:15 prueft er ohne KI, ob verschickte
# GLS-/GEL-Sendungen angekommen sind (operations/scripts/sendungswaechter.mjs). Kein Abruf bei GLS, bei GEL nur mit Schalter. Meldet erst mit dem
# Schalter ~/teppich-paradies-analyse/versandkosten/sendungswaechter.json {"melden": true}. Plist zeigt auf ~/tp-dashboard.
# --kettel-whatsapp richtet net.teppich-paradies.kettel-whatsapp ein: Mo-Sa 6:00, 7:45, 8:00, 9:45-17:45 alle 2 Std. bekommen Abholer (ab 6 Uhr) und
# Kettler die freigegebenen WhatsApp-Vorlagen, sobald die AB einen Abholtag nennt (operations/scripts/kettel-whatsapp.mjs).
# Ohne KI. Zugang selbst anlegen: ~/teppich-paradies-analyse/whatsapp/zugang.json (chmod 600). Plist zeigt auf ~/tp-dashboard.
# --whatsapp-dolmetscher richtet net.teppich-paradies.whatsapp-dolmetscher ein: dauernd, holt alle 5 s die Webhooks beim
# Worker tp-whatsapp-eingang und uebersetzt Auftraege an den Abholer und seine Antworten (operations/scripts/whatsapp-dolmetscher.mjs).
#
# --zugaenge richtet net.teppich-paradies.zugaenge ein: prueft taeglich 8 Uhr nur lesend, ob die
# Anmeldungen noch gelten (operations/scripts/zugaenge-pruefen.mjs). Plist zeigt auf ~/tp-dashboard.
#
# --postfach-zustellung richtet net.teppich-paradies.postfach-zustellung ein: prueft 8:10 und 17:10, ob alles, was Gmail
# (kontakt@) an verkauf@ weiterleitet, dort angekommen ist (operations/scripts/postfach-zustellung.mjs, nur lesend,
# ohne KI). Fehlt etwas, wird der Lauf rot (Control Center: Mac-Dienst gestoert). Plist zeigt auf ~/tp-dashboard.
#
# --mail-entwuerfe richtet net.teppich-paradies.mail-entwuerfe ein: alle 5 Minuten Gmail-Entwuerfe
# mit Anhang aus ~/teppich-paradies-analyse/mail-entwuerfe/eingang/ anlegen, nie senden
# (operations/scripts/mail-entwuerfe.mjs). Plist zeigt auf ~/tp-dashboard.
#
# --gel-diesel richtet net.teppich-paradies.gel-diesel ein: traegt den woechentlichen Dieselzuschlag
# der Spedition (GEL) dienstags und montags 9:30 Uhr in die private Tarifdatei ein
# (operations/scripts/gel-diesel-nachtragen.mjs). Die Plist zeigt auf ~/tp-dashboard, deshalb
# laesst sich der Schalter aus jedem Checkout setzen; ohne das Skript dort schlaegt der Lauf fehl.
#
# --postfach-entwuerfe richtet net.teppich-paradies.postfach-entwuerfe einzeln ein (Antwort-
# Entwuerfe in Gmail, nie senden). Gehoert bewusst nicht zu --routinen: Ein erneutes --routinen
# soll diesen Lauf nicht nebenbei einschalten. Bremse: Datei routinen/postfach-entwuerfe/aus.
#
# --nur-nachziehen richtet net.teppich-paradies.nachziehen ein: zieht den Dienst-Checkout
# alle 5 Minuten getestet auf main nach (operations/scripts/betrieb-nachziehen.mjs).
#
# --routinen schaltet die Routinen als Mac-Dienst ein (operations/README.md, Abschnitt
# "Routinen als Mac-Dienst"): kopiert die Auftragstexte einmalig aus den App-Aufgaben nach
# ~/teppich-paradies-analyse/routinen/auftraege/, prueft per Werkzeugprobe, dass claude -p
# alle Pflichtwerkzeuge hat, und richtet dann net.teppich-paradies.fehler-vorpruefung,
# .postfach und .datenstand ein (laedt sie). Vorher die App-Aufgaben pausieren, sonst
# laufen beide doppelt. Nur aus dem Dienst-Checkout (Zweig dashboard-betrieb).
#
# Die Sicherung ersetzt den bisherigen gleichnamigen Claude-Zeitplan.
# Diesen vor der Installation pausieren, damit nur ein taeglicher Lauf bleibt.
#
# Installiert NICHTS, was ohne Shopify-Zugang nur Fehler produzieren wuerde:
# der Sync-Dienst braucht SHOPIFY_ADMIN_TOKEN oder SHOPIFY_CLIENT_ID/SECRET
# in .env.local (operations/sync/zugang.mjs). Fehlt beides, installiert
# dieses Skript den Sync-Dienst nicht, sondern gibt die Anleitung aus, wie
# der Zugang eingerichtet wird (domains/shopify/admin-token-oauth.md) - kein
# launchd-Dienst, der alle 60 Sekunden mit derselben Fehlermeldung neu startet.
#
# Jeder Schritt ist einzeln wiederholbar und meldet klar, was fehlt.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ENV_DATEI="${REPO}/.env.local"
LAUNCH_AGENTS_DIR="${HOME}/Library/LaunchAgents"
DASHBOARD_LABEL="net.teppich-paradies.dashboard"
DASHBOARD_PLIST="${LAUNCH_AGENTS_DIR}/${DASHBOARD_LABEL}.plist"
SYNC_LABEL="net.teppich-paradies.sync"
SYNC_VORLAGE="${REPO}/operations/launchagents/${SYNC_LABEL}.plist.vorlage"
SYNC_PLIST="${LAUNCH_AGENTS_DIR}/${SYNC_LABEL}.plist"
SICHERUNG_LABEL="net.teppich-paradies.sicherung"
AUSSER_HAUS_LABEL="net.teppich-paradies.sicherung-ausser-haus"
NACHZIEHEN_LABEL="net.teppich-paradies.nachziehen"
GEL_DIESEL_LABEL="net.teppich-paradies.gel-diesel"
SPIEGEL_LABEL="net.teppich-paradies.spiegel-waechter"
SAMMELDATEI_LABEL="net.teppich-paradies.sammeldatei"
BANK_ABRUF_LABEL="net.teppich-paradies.bank-abruf"
AUSZUG_TELEGRAM_LABEL="net.teppich-paradies.auszug-telegram"
SEKRETAER_FRAGE_LABEL="net.teppich-paradies.sekretaer-frage"
MAIL_ENTWUERFE_LABEL="net.teppich-paradies.mail-entwuerfe"
ZUGAENGE_LABEL="net.teppich-paradies.zugaenge"
POSTFACH_ZUSTELLUNG_LABEL="net.teppich-paradies.postfach-zustellung"
KETTEL_WHATSAPP_LABEL="net.teppich-paradies.kettel-whatsapp"
SENDUNGSWAECHTER_LABEL="net.teppich-paradies.sendungswaechter"
WHATSAPP_DOLMETSCHER_LABEL="net.teppich-paradies.whatsapp-dolmetscher"
SEKRETAER_LABEL="net.teppich-paradies.sekretaer"
STAND_DATEI_LABEL="net.teppich-paradies.stand-datei"
PREISVERLAUF_LABEL="net.teppich-paradies.preisverlauf"
BETRIEBSKENNZAHLEN_LABEL="net.teppich-paradies.betriebskennzahlen"
GOOGLE_ANTWORTEN_LABEL="net.teppich-paradies.google-antworten"
WORKTREES_LABEL="net.teppich-paradies.worktrees-aufraeumen"
FAHRTEN_LABEL="net.teppich-paradies.fahrten"
HERZSCHLAG_LABEL="net.teppich-paradies.herzschlag"

if [[ "$#" -gt 1 || ( "$#" -eq 1 && "$1" != "--nur-sicherung" && "$1" != "--nur-nachziehen" && "$1" != "--routinen" && "$1" != "--postfach-entwuerfe" && "$1" != "--gel-diesel" && "$1" != "--fahrten" && "$1" != "--spiegel-waechter" && "$1" != "--sammeldatei" && "$1" != "--mail-entwuerfe" && "$1" != "--zugaenge" && "$1" != "--abwesenheit" && "$1" != "--postfach-zustellung" && "$1" != "--kettel-whatsapp" && "$1" != "--sendungswaechter" && "$1" != "--whatsapp-dolmetscher" && "$1" != "--sekretaer" && "$1" != "--sekretaer-frage" && "$1" != "--stand-datei" && "$1" != "--preisverlauf" && "$1" != "--betriebskennzahlen" && "$1" != "--google-antworten" && "$1" != "--worktrees-aufraeumen" && "$1" != "--bank-abruf" && "$1" != "--herzschlag" && "$1" != "--erfolgsmeldung" ) ]]; then
  printf 'Aufruf: bash operations/scripts/dienste-einrichten.sh [--nur-sicherung | --nur-nachziehen | --routinen | --postfach-entwuerfe | --gel-diesel | --fahrten | --spiegel-waechter | --sammeldatei | --mail-entwuerfe | --zugaenge | --abwesenheit | --postfach-zustellung | --kettel-whatsapp | --sendungswaechter | --whatsapp-dolmetscher | --sekretaer | --sekretaer-frage | --stand-datei | --preisverlauf | --betriebskennzahlen | --google-antworten | --worktrees-aufraeumen | --bank-abruf | --herzschlag | --erfolgsmeldung]\n' >&2
  exit 1
fi

schritt() { printf '\n\033[1m== %s\033[0m\n' "$1"; }
hinweis() { printf '   %s\n' "$1"; }
ok()      { printf '   \033[32m%s\033[0m\n' "$1"; }
fehlt()   { printf '   \033[33m%s\033[0m\n' "$1"; }
fehler()  { printf '\n\033[31mAbbruch: %s\033[0m\n' "$1" >&2; }

if [[ "$(uname)" != "Darwin" ]]; then
  fehler "launchd-Dienste gibt es nur auf macOS. Auf diesem Rechner laeuft nichts davon."
  exit 1
fi

command -v node >/dev/null || { fehler "Node fehlt (wird fuer beide Dienste gebraucht)."; exit 1; }
NODE_PFAD="$(command -v node)"
mkdir -p "${LAUNCH_AGENTS_DIR}"

# Plist aus operations/launchagents/<label>.plist.vorlage erzeugen und (neu) laden.
# Rueckgabe 0 auch, wenn der Dienst schon unveraendert laeuft.
vorlage_einrichten() {
  local label="$1"
  local vorlage="${REPO}/operations/launchagents/${label}.plist.vorlage"
  local plist="${LAUNCH_AGENTS_DIR}/${label}.plist"
  mkdir -p "${HOME}/Library/Logs"
  local tmp="${plist}.$$.tmp"
  # XML-Sonderzeichen in lokalen Pfaden sicher maskieren.
  "${NODE_PFAD}" --input-type=module - "${vorlage}" "${tmp}" "${HOME}" "${REPO}" "${NODE_PFAD}" <<'JS'
import fs from 'node:fs';
import path from 'node:path';
const [vorlage, ziel, heim, repo, node] = process.argv.slice(2);
const xml = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
let text = fs.readFileSync(vorlage, 'utf8');
for (const [k, v] of [['__HOME__', heim], ['__REPO_PFAD__', repo], ['__NODE_PFAD__', node], ['__NODE_DIR__', path.dirname(node)]]) text = text.replaceAll(k, xml(v));
fs.writeFileSync(ziel, text, { mode: 0o600 });
JS
  if ! plutil -lint "${tmp}"; then
    rm -f "${tmp}"
    return 1
  fi
  if [[ -f "${plist}" ]] && cmp -s "${tmp}" "${plist}" && launchctl list "${label}" >/dev/null 2>&1; then
    rm -f "${tmp}"
    ok "Bereits eingerichtet; kein zweiter Dienst gestartet."
    return 0
  fi
  # Aufrufer nutzen `vorlage_einrichten … || return 1`; dort greift set -e nicht, also selbst pruefen.
  if launchctl list "${label}" >/dev/null 2>&1; then
    launchctl bootout "gui/$(id -u)/${label}" || { rm -f "${tmp}"; return 1; }
  fi
  mv "${tmp}" "${plist}" || { rm -f "${tmp}"; return 1; }
  launchctl bootstrap "gui/$(id -u)" "${plist}" || return 1
}

sicherung_einrichten() {
  schritt "Taegliche Betriebssicherung (${SICHERUNG_LABEL})"
  vorlage_einrichten "${SICHERUNG_LABEL}" || return 1
  ok "Taeglich 22:30 Uhr und beim Anmelden; ohne KI-Kontingent."
  hinweis "Log: ${HOME}/Library/Logs/teppich-paradies-sicherung.log"
  # Die Kopie ausser Haus braucht Dropbox und den Schluessel im Schluesselbund; ohne beides bleibt sie aus.
  if [[ -d "${HOME}/Dropbox/Teppich Paradies Sicherung" ]] && security find-generic-password -s "${AUSSER_HAUS_LABEL}" -a sicherung >/dev/null 2>&1; then
    schritt "Verschluesselte Kopie in die Dropbox (${AUSSER_HAUS_LABEL})"
    vorlage_einrichten "${AUSSER_HAUS_LABEL}" || return 1
    ok "Taeglich 23:00 Uhr und beim Anmelden; ohne KI-Kontingent."
  else
    hinweis "Kopie ausser Haus nicht eingerichtet: Dropbox-Ordner oder Schluessel fehlt (operations/README.md)."
  fi
}

nachziehen_einrichten() {
  schritt "Dashboard automatisch nachziehen (${NACHZIEHEN_LABEL})"
  if [[ "$(git -C "${REPO}" symbolic-ref --quiet --short HEAD 2>/dev/null)" != "dashboard-betrieb" ]]; then
    fehler "Nur aus dem Dienst-Checkout (Zweig dashboard-betrieb) einrichten, nicht aus ${REPO}."
    return 1
  fi
  vorlage_einrichten "${NACHZIEHEN_LABEL}" || return 1
  ok "Alle 5 Minuten: neue Stände von main erst testen, dann uebernehmen; ohne KI-Kontingent."
  hinweis "Stand: npm run -s betrieb:nachziehen -- --status"
  hinweis "Log: ${HOME}/Library/Logs/teppich-paradies-nachziehen.log"
}

ROUTINEN_LABELS=(net.teppich-paradies.fehler-vorpruefung net.teppich-paradies.postfach net.teppich-paradies.datenstand net.teppich-paradies.ki-stand)
ROUTINEN_AUFGABEN=(fehlermeldungen-werkbank lieferbelege-postfach serviceanfragen-postfach)

# Auftragstext fuer den Lauf sekretaer-frage: aus operations/routinen/vorlagen/ nach routinen/auftraege/.
# Eine vorhandene Kopie bleibt (der Inhaber darf sie angepasst haben); Abweichung zur Vorlage wird nur gemeldet.
sekretaer_frage_auftrag() {
  local quelle="${REPO}/operations/routinen/vorlagen/sekretaer-frage.md"
  local ziel="${HOME}/teppich-paradies-analyse/routinen/auftraege/sekretaer-frage.md"
  if [[ ! -f "${quelle}" ]]; then
    fehler "Vorlage fehlt: ${quelle} - erst main nachziehen (npm run -s betrieb:nachziehen -- --status)."
    return 1
  fi
  mkdir -p "${HOME}/teppich-paradies-analyse/routinen/auftraege"
  chmod 700 "${HOME}/teppich-paradies-analyse/routinen" "${HOME}/teppich-paradies-analyse/routinen/auftraege"
  if [[ -f "${ziel}" ]]; then
    if cmp -s "${quelle}" "${ziel}"; then
      ok "Auftrag sekretaer-frage: vorhanden, entspricht der Vorlage."
    else
      fehlt "Auftrag sekretaer-frage: vorhanden, weicht von der Vorlage ab (bleibt unveraendert): ${ziel}"
    fi
  else
    install -m 600 "${quelle}" "${ziel}"
    ok "Auftrag sekretaer-frage: aus der Vorlage kopiert."
  fi
}

routinen_einrichten() {
  schritt "Routinen als Mac-Dienst (Fehlermeldungen, Postfach, Datenstand)"
  # Die Plists zeigen auf ${REPO}; dort muss main mit den Skripten schon nachgezogen sein.
  if [[ "$(git -C "${REPO}" symbolic-ref --quiet --short HEAD 2>/dev/null)" != "dashboard-betrieb" ]]; then
    fehler "Nur aus dem Dienst-Checkout (Zweig dashboard-betrieb) einrichten, nicht aus ${REPO}."
    return 1
  fi
  local datei
  for datei in operations/scripts/claude-lauf.mjs operations/scripts/routine-wache.mjs operations/scripts/datenstand-pruefen.mjs operations/scripts/ki-stand.mjs operations/lib/ki-stand.mjs operations/lib/routinen.mjs operations/lib/routine-wache.mjs; do
    if [[ ! -f "${REPO}/${datei}" ]]; then
      fehler "${REPO} hat ${datei} noch nicht - erst main nachziehen (npm run -s betrieb:nachziehen -- --status)."
      return 1
    fi
  done
  if [[ ! -x "${HOME}/.local/bin/claude" ]]; then
    fehler "claude fehlt unter ${HOME}/.local/bin/claude."
    return 1
  fi
  local analyse="${HOME}/teppich-paradies-analyse/routinen"
  mkdir -p "${analyse}/fehlermeldungen" "${analyse}/postfach" "${analyse}/datenstand" "${analyse}/ki-stand" "${analyse}/auftraege"
  chmod 700 "${analyse}" "${analyse}/auftraege"

  # Auftragstexte einmalig aus den App-Aufgaben kopieren (privat: enthalten u. a. die
  # Werkbank-Adresse). Eine vorhandene Kopie bleibt - der Dienst liest nur sie.
  local aufgabe quelle ziel
  for aufgabe in "${ROUTINEN_AUFGABEN[@]}"; do
    ziel="${analyse}/auftraege/${aufgabe}.md"
    quelle="${HOME}/.claude/scheduled-tasks/${aufgabe}/SKILL.md"
    if [[ -f "${ziel}" ]]; then
      ok "Auftrag ${aufgabe}: vorhanden, bleibt unveraendert."
    elif [[ -f "${quelle}" ]]; then
      install -m 600 "${quelle}" "${ziel}"
      ok "Auftrag ${aufgabe}: aus der App-Aufgabe kopiert."
    else
      fehler "Auftrag ${aufgabe} fehlt: weder ${ziel} noch ${quelle}."
      return 1
    fi
  done

  # Auftragstext des Sekretaer-Laufs (Stufe P2) aus der Vorlage im Repository; Plist gehoert nicht zu --routinen.
  sekretaer_frage_auftrag || return 1

  # Vor dem Laden: hat claude -p unter launchd-Bedingungen (leere Umgebung wie in der Plist)
  # alle Pflichtwerkzeuge? Startet claude nur bis zum init-Ereignis - kein Auftrag, keine Arbeit.
  schritt "Werkzeugprobe (claude -p bis zum Start)"
  local lauf
  for lauf in fehlermeldungen postfach; do
    if ! (cd "${REPO}" && env -i HOME="${HOME}" PATH="$(dirname "${NODE_PFAD}"):/usr/bin:/bin:/usr/sbin:/sbin" TZ=Europe/Berlin \
        TP_PRIVAT_DIR="${HOME}/teppich-paradies-analyse" TP_DIENST_DIR="${REPO}" \
        "${NODE_PFAD}" operations/scripts/claude-lauf.mjs "${lauf}" --werkzeugprobe); then
      fehler "Werkzeugprobe ${lauf} fehlgeschlagen - kein Routine-Dienst geladen."
      return 1
    fi
  done

  local label
  for label in "${ROUTINEN_LABELS[@]}"; do
    schritt "${label}"
    vorlage_einrichten "${label}" || return 1
    ok "Eingerichtet und geladen."
  done
  hinweis ""
  hinweis "Logs: ${analyse}/{fehlermeldungen,postfach,datenstand,ki-stand}/dienst.log"
  hinweis "Die App-Aufgaben fehlermeldungen-werkbank, lieferbelege-postfach und serviceanfragen-postfach"
  hinweis "muessen pausiert sein (nicht geloescht) - sonst laufen beide doppelt."
  hinweis "Abschalten: launchctl bootout gui/$(id -u)/<label>, dann ~/Library/LaunchAgents/<label>.plist loeschen."
}

postfach_entwuerfe_einrichten() {
  local label="net.teppich-paradies.postfach-entwuerfe"
  local ordner="${HOME}/teppich-paradies-analyse/routinen"
  schritt "Postfach: Einordnung und Antwort-Entwuerfe (${label})"
  if [[ "$(git -C "${REPO}" symbolic-ref --quiet --short HEAD 2>/dev/null)" != "dashboard-betrieb" ]]; then
    fehler "Nur aus dem Dienst-Checkout (Zweig dashboard-betrieb) einrichten, nicht aus ${REPO}."
    return 1
  fi
  if [[ ! -f "${ordner}/auftraege/postfach-entwuerfe.md" ]]; then
    fehler "Auftragstext fehlt: ${ordner}/auftraege/postfach-entwuerfe.md"
    return 1
  fi
  if [[ ! -f "${ordner}/postfach-entwuerfe/labels.json" ]]; then
    fehler "Label-Zuordnung fehlt: ${ordner}/postfach-entwuerfe/labels.json"
    return 1
  fi
  chmod 700 "${ordner}/postfach-entwuerfe"
  if ! (cd "${REPO}" && env -i HOME="${HOME}" PATH="$(dirname "${NODE_PFAD}"):/usr/bin:/bin:/usr/sbin:/sbin" TZ=Europe/Berlin \
      TP_PRIVAT_DIR="${HOME}/teppich-paradies-analyse" TP_DIENST_DIR="${REPO}" \
      "${NODE_PFAD}" operations/scripts/claude-lauf.mjs postfach-entwuerfe --werkzeugprobe); then
    fehler "Werkzeugprobe postfach-entwuerfe fehlgeschlagen - Dienst nicht geladen."
    return 1
  fi
  vorlage_einrichten "${label}" || return 1
  ok "Eingerichtet und geladen: Mo-Sa ab 7:05 und ab 13:05 Uhr (je bis zu drei Laeufe), Claude nur bei neuen Mails."
  hinweis "Bremse: touch ${ordner}/postfach-entwuerfe/aus  (loeschen schaltet wieder ein)"
  hinweis "Auswertung: npm run -s entwuerfe -- auswerten"
}

gel_diesel_einrichten() {
  schritt "GEL-Dieselzuschlag woechentlich nachtragen (${GEL_DIESEL_LABEL})"
  vorlage_einrichten "${GEL_DIESEL_LABEL}" || return 1
  ok "Eingerichtet: dienstags und montags 9:30 Uhr; ohne KI-Kontingent, nur lesender Abruf."
  if [[ ! -f "${HOME}/tp-dashboard/operations/scripts/gel-diesel-nachtragen.mjs" ]]; then
    fehlt "Das Skript fehlt in ~/tp-dashboard noch - erst main nachziehen (npm run -s betrieb:nachziehen -- --status); bis dahin schlaegt der Lauf fehl."
  fi
  hinweis "Probe: cd ~/tp-dashboard && npm run -s gel-diesel:nachtragen"
  hinweis "Log: ${HOME}/Library/Logs/teppich-paradies-gel-diesel.log"
}

spiegel_waechter_einrichten() {
  schritt "Waechter gegen fremde Spiegelseiten, taeglich 7:10 (${SPIEGEL_LABEL})"
  vorlage_einrichten "${SPIEGEL_LABEL}" || return 1
  ok "Eingerichtet: taeglich 7:10 Uhr; ohne KI, nur lesende Abrufe."
  if [[ ! -f "${HOME}/tp-dashboard/operations/scripts/spiegel-waechter.mjs" ]]; then
    fehlt "Das Skript fehlt in ~/tp-dashboard noch - erst main nachziehen (npm run -s betrieb:nachziehen -- --status)."
  fi
  hinweis "Probe: cd ~/tp-dashboard && npm run -s spiegel:waechter -- --trocken"
}

sammeldatei_einrichten() {
  schritt "SEPA-Sammeldatei mit Freigabe, stuendlich (${SAMMELDATEI_LABEL})"
  if [[ ! -f "${HOME}/teppich-paradies-analyse/zahlungen/konfiguration.json" ]]; then
    fehler "Konfiguration fehlt: ~/teppich-paradies-analyse/zahlungen/konfiguration.json"
    return 1
  fi
  vorlage_einrichten "${SAMMELDATEI_LABEL}" || return 1
  ok "Eingerichtet: freitags 10 Uhr Entwurf, Datei erst nach Freigabe im Control Center (stuendliche Pruefung)."
  hinweis "Vorher den Umsatz-Export der Bank nach ~/teppich-paradies-analyse/laden-entlastung-2026-11/bank-export/ legen."
  hinweis "Log: ${HOME}/Library/Logs/teppich-paradies-sammeldatei.log"
  # Kontoauszug per Telegram (Benutzer 04.12.2026): gehoert zur Sammeldatei, braucht den Sekretaer-Zugang.
  schritt "Telegram-Abholer des Sekretaers, Dauerbetrieb mit Long Polling (${AUSZUG_TELEGRAM_LABEL})"
  if [[ ! -f "${HOME}/teppich-paradies-analyse/sekretaer/telegram.json" ]]; then
    fehlt "Telegram-Zugang fehlt (~/teppich-paradies-analyse/sekretaer/telegram.json): Abholer nicht eingerichtet."
    return 0
  fi
  vorlage_einrichten "${AUSZUG_TELEGRAM_LABEL}" || return 1
  ok "Eingerichtet: Knoepfe und Antworten im Bot wirken in Sekunden; eine CSV im Telegram-Chat landet nach Pruefung im Bank-Ordner."
  hinweis "Log: ${HOME}/Library/Logs/teppich-paradies-auszug-telegram.log"
}

bank_abruf_einrichten() {
  schritt "Kontoumsaetze per FinTS lesen, taeglich 6:30 und freitags 9:45 (${BANK_ABRUF_LABEL})"
  if [[ ! -f "${HOME}/tp-dashboard/operations/scripts/bank_fints_abruf.py" ]]; then
    fehler "~/tp-dashboard hat bank_fints_abruf.py noch nicht - erst main nachziehen (npm run -s betrieb:nachziehen -- --status)."
    return 1
  fi
  if ! security find-generic-password -s tp-fints-commerzbank -a pin >/dev/null 2>&1; then
    fehler "PIN fehlt im Schluesselbund (Dienst tp-fints-commerzbank, Konto pin)."
    return 1
  fi
  vorlage_einrichten "${BANK_ABRUF_LABEL}" || return 1
  ok "Eingerichtet: Umsaetze nur lesen, CSV nach laden-entlastung-2026-11/bank-export/."
  hinweis "Log: ${HOME}/Library/Logs/teppich-paradies-bank-abruf.log"
}

if [[ "${1:-}" == "--bank-abruf" ]]; then
  bank_abruf_einrichten
  exit 0
fi
mail_entwuerfe_einrichten() {
  schritt "Gmail-Entwuerfe aus dem Ordner (${MAIL_ENTWUERFE_LABEL})"
  if [[ ! -f "${HOME}/teppich-paradies-analyse/nachfassen/postfach.json" ]]; then
    fehler "Postfach-Zugang fehlt: ~/teppich-paradies-analyse/nachfassen/postfach.json"
    return 1
  fi
  mkdir -p "${HOME}/teppich-paradies-analyse/mail-entwuerfe/eingang"
  chmod 700 "${HOME}/teppich-paradies-analyse/mail-entwuerfe"
  vorlage_einrichten "${MAIL_ENTWUERFE_LABEL}" || return 1
  ok "Alle 5 Minuten: Auftraege aus mail-entwuerfe/eingang/ werden Entwuerfe in kontakt@; sendet nie."
  if [[ ! -f "${HOME}/tp-dashboard/operations/scripts/mail-entwuerfe.mjs" ]]; then
    fehlt "Das Skript fehlt in ~/tp-dashboard noch - erst main nachziehen; bis dahin schlaegt der Lauf fehl."
  fi
  hinweis "Aus der Cloud: Auftraege in ~/Dropbox/TP Mail-Entwuerfe/, Formularvorlagen in ~/teppich-paradies-analyse/mail-entwuerfe/vorlagen/"
  # Nur-online-Platzhalter darf launchd nicht laden (24.11.2026); der Ordner muss offline verfuegbar sein.
  # shortcut: com.dropbox.fp_hydration_policy ist ein undokumentiertes Dropbox-Attribut; fehlt es, nur Hinweis.
  local dropbox_ordner="${HOME}/Dropbox/TP Mail-Entwuerfe"
  if xattr -p com.dropbox.fp_hydration_policy "${dropbox_ordner}" >/dev/null 2>&1; then
    ok "Dropbox-Ordner 'TP Mail-Entwuerfe' ist offline verfuegbar."
  else
    fehlt "Einrichtungsschritt: Dropbox-Ordner 'TP Mail-Entwuerfe' im Finder per Rechtsklick auf 'Offline verfuegbar' stellen."
  fi
  hinweis "Log: ${HOME}/Library/Logs/teppich-paradies-mail-entwuerfe.log"
}

sendungswaechter_einrichten() {
  schritt "Sendungswaechter fuer GLS und GEL, Mo-Sa 9:15 und 15:15 (${SENDUNGSWAECHTER_LABEL})"
  if [[ ! -f "${HOME}/teppich-paradies-analyse/versandkosten/sendungswaechter.json" ]]; then
    fehlt "Schalter fehlt: ~/teppich-paradies-analyse/versandkosten/sendungswaechter.json - bis dahin laeuft nur der Trockenlauf (nichts wird gemeldet)."
  fi
  vorlage_einrichten "${SENDUNGSWAECHTER_LABEL}" || return 1
  ok "Eingerichtet: Mo-Sa 9:15 und 15:15; ohne KI, sendet keine Mails."
  if [[ ! -f "${HOME}/tp-dashboard/operations/scripts/sendungswaechter.mjs" ]]; then
    fehlt "Das Skript fehlt in ~/tp-dashboard noch - erst main nachziehen (npm run -s betrieb:nachziehen -- --status); bis dahin schlaegt der Lauf fehl."
  fi
  hinweis "Probe: cd ~/tp-dashboard && npm run -s sendungswaechter -- --trocken"
  hinweis "Log: ${HOME}/Library/Logs/teppich-paradies-sendungswaechter.log"
}

kettel_whatsapp_einrichten() {
  schritt "Kettel-Nachrichten per WhatsApp, Mo-Sa 6:00, 7:45, 8:00, 9:45-17:45 alle 2 Std. (${KETTEL_WHATSAPP_LABEL})"
  if [[ ! -f "${HOME}/teppich-paradies-analyse/whatsapp/zugang.json" ]]; then
    fehlt "Zugang fehlt: ~/teppich-paradies-analyse/whatsapp/zugang.json (chmod 600) - der Dienst meldet bis dahin nur wartet-zugang."
  fi
  vorlage_einrichten "${KETTEL_WHATSAPP_LABEL}" || return 1
  ok "Eingerichtet: Mo-Sa 6:00, 7:45, 8:00, 9:45-17:45 alle 2 Std.; Abholer ab 6, Kettler ab 8 Uhr; ohne KI, je Auftrag und Abholtag einmal."
  hinweis "Probe: cd ~/tp-dashboard && node operations/scripts/kettel-whatsapp.mjs (Trockenlauf)"
  hinweis "Log: ${HOME}/Library/Logs/teppich-paradies-kettel-whatsapp.log"
}

whatsapp_dolmetscher_einrichten() {
  schritt "WhatsApp-Dolmetscher, dauernd (${WHATSAPP_DOLMETSCHER_LABEL})"
  local zugang="${HOME}/teppich-paradies-analyse/whatsapp/zugang.json"
  if [[ ! -f "${zugang}" ]] || ! /usr/bin/grep -q '"appSecret"' "${zugang}" || ! /usr/bin/grep -q '"eingang"' "${zugang}"; then
    fehlt "Zugang unvollstaendig: appSecret und eingang {url, schluessel} in ${zugang} - der Dienst wartet bis dahin."
  fi
  vorlage_einrichten "${WHATSAPP_DOLMETSCHER_LABEL}" || return 1
  ok "Eingerichtet: laeuft dauernd, Abruf alle 5 s; Claude ueber das Abo, Rueckfall Gemini (agy)."
  hinweis "Probe: cd ~/tp-dashboard && node operations/scripts/whatsapp-dolmetscher.mjs --probe '<Rufname>, hol morgen 2 Rollen'"
  hinweis "Log: ${HOME}/Library/Logs/teppich-paradies-whatsapp-dolmetscher.log"
}

zugaenge_einrichten() {
  schritt "Zugangs-Waechter, taeglich 8:00 (${ZUGAENGE_LABEL})"
  vorlage_einrichten "${ZUGAENGE_LABEL}" || return 1
  ok "Eingerichtet: taeglich 8:00 Uhr; ohne KI, nur lesende Pruefungen."
  if [[ ! -f "${HOME}/tp-dashboard/operations/scripts/zugaenge-pruefen.mjs" ]]; then
    fehlt "Das Skript fehlt in ~/tp-dashboard noch - erst main nachziehen (npm run -s betrieb:nachziehen -- --status)."
  fi
  hinweis "Probe: cd ~/tp-dashboard && node operations/scripts/zugaenge-pruefen.mjs --trocken"
  hinweis "Log: ${HOME}/Library/Logs/teppich-paradies-zugaenge.log"
}

abwesenheit_einrichten() {
  schritt "Bestellungen bei Abwesenheit nachsenden, halbstuendlich (net.teppich-paradies.abwesenheit)"
  vorlage_einrichten "net.teppich-paradies.abwesenheit" || return 1
  ok "Eingerichtet; ohne KI. Bremse: ~/teppich-paradies-analyse/abwesenheit/aus"
  hinweis "Probe: cd ~/tp-dashboard && node operations/scripts/abwesenheit-weiterleiten.mjs --trocken"
  hinweis "Log: ${HOME}/Library/Logs/teppich-paradies-abwesenheit.log"
}

postfach_zustellung_einrichten() {
  schritt "Zustellungs-Waechter kontakt@ -> verkauf@, 8:10 und 17:10 (${POSTFACH_ZUSTELLUNG_LABEL})"
  vorlage_einrichten "${POSTFACH_ZUSTELLUNG_LABEL}" || return 1
  ok "Eingerichtet: taeglich 8:10 und 17:10 Uhr; ohne KI, nur lesend. Fehlende Mails stehen gelb als Befund im Control Center."
  if [[ ! -f "${HOME}/tp-dashboard/operations/scripts/postfach-zustellung.mjs" ]]; then
    fehlt "Das Skript fehlt in ~/tp-dashboard noch - erst main nachziehen (npm run -s betrieb:nachziehen -- --status)."
  fi
  hinweis "Probe: cd ~/tp-dashboard && node operations/scripts/postfach-zustellung.mjs"
  hinweis "Log: ${HOME}/Library/Logs/teppich-paradies-postfach-zustellung.log"
}

sekretaer_frage_einrichten() {
  local ordner="${HOME}/teppich-paradies-analyse/routinen"
  schritt "Sekretaer: freie Fragen beantworten, Ersatzdienst alle 10 Minuten (${SEKRETAER_FRAGE_LABEL})"
  if [[ "$(git -C "${REPO}" symbolic-ref --quiet --short HEAD 2>/dev/null)" != "dashboard-betrieb" ]]; then
    fehler "Nur aus dem Dienst-Checkout (Zweig dashboard-betrieb) einrichten, nicht aus ${REPO}."
    return 1
  fi
  if [[ ! -x "${HOME}/.local/bin/claude" ]]; then
    fehler "claude fehlt unter ${HOME}/.local/bin/claude."
    return 1
  fi
  if [[ ! -f "${ordner}/postfach-entwuerfe/labels.json" ]]; then
    fehlt "Label-Zuordnung fehlt (${ordner}/postfach-entwuerfe/labels.json): der Lauf kann dann keine Labels setzen, antwortet aber."
  fi
  sekretaer_frage_auftrag || return 1
  mkdir -p "${ordner}/sekretaer-frage" "${HOME}/teppich-paradies-analyse/sekretaer/fragen"
  chmod 700 "${ordner}/sekretaer-frage" "${HOME}/teppich-paradies-analyse/sekretaer" "${HOME}/teppich-paradies-analyse/sekretaer/fragen"
  if ! (cd "${REPO}" && env -i HOME="${HOME}" PATH="$(dirname "${NODE_PFAD}"):/usr/bin:/bin:/usr/sbin:/sbin" TZ=Europe/Berlin \
      TP_PRIVAT_DIR="${HOME}/teppich-paradies-analyse" TP_DIENST_DIR="${REPO}" \
      "${NODE_PFAD}" operations/scripts/claude-lauf.mjs sekretaer-frage --werkzeugprobe); then
    fehler "Werkzeugprobe sekretaer-frage fehlgeschlagen - Dienst nicht geladen."
    return 1
  fi
  vorlage_einrichten "${SEKRETAER_FRAGE_LABEL}" || return 1
  ok "Eingerichtet und geladen: alle 10 Minuten, jederzeit; Claude nur bei offenen Fragen. Hauptstart: der Telegram-Abholer."
  hinweis "Der Abholer braucht die Plist mit AbandonProcessGroup fuer den Direktstart: bash operations/scripts/dienste-einrichten.sh --sammeldatei"
  hinweis "Probe: cd ${REPO} && node operations/scripts/claude-lauf.mjs sekretaer-frage --trocken"
  hinweis "Log: ${ordner}/sekretaer-frage/dienst.log"
}

sekretaer_einrichten() {
  schritt "Sekretaer-Bericht, stuendlich (${SEKRETAER_LABEL})"
  vorlage_einrichten "${SEKRETAER_LABEL}" || return 1
  ok "Eingerichtet: stuendlich; Mo-Sa 7-19 Uhr, ab 8 Uhr Tagesbericht, danach nur Neues. Ohne KI, nur lesen und melden."
  if [[ ! -f "${HOME}/tp-dashboard/operations/scripts/sekretaer.mjs" ]]; then
    fehlt "Das Skript fehlt in ~/tp-dashboard noch - erst main nachziehen (npm run -s betrieb:nachziehen -- --status)."
  fi
  local telegram="${HOME}/teppich-paradies-analyse/sekretaer/telegram.json"
  if [[ ! -f "${telegram}" ]]; then
    fehlt "Telegram noch nicht eingerichtet: Bot bei BotFather anlegen, dann ${telegram} mit token, chatId und link selbst anlegen und chmod 600 setzen. Bis dahin: Mac-Mitteilung und Datei."
  fi
  hinweis "Probe: cd ~/tp-dashboard && node operations/scripts/sekretaer.mjs --trocken"
  hinweis "Log: ${HOME}/Library/Logs/teppich-paradies-sekretaer.log"
}

stand_datei_einrichten() {
  schritt "Stand-Datei fuer alle KIs, stuendlich (${STAND_DATEI_LABEL})"
  vorlage_einrichten "${STAND_DATEI_LABEL}" || return 1
  ok "Eingerichtet: stuendlich zur Minute 40; schreibt STAND.md in den Gedaechtnis-Vault und ins Werkbank-Repository. Ohne KI."
  if [[ ! -f "${HOME}/tp-dashboard/operations/scripts/stand-datei.mjs" ]]; then
    fehlt "Das Skript fehlt in ~/tp-dashboard noch - erst main nachziehen (npm run -s betrieb:nachziehen -- --status)."
  fi
  hinweis "Probe: cd ~/tp-dashboard && node operations/scripts/stand-datei.mjs --trocken"
  hinweis "Abschalten: TP_STAND_VAULT_DATEI=aus und/oder TP_STAND_WERKBANK_DATEI=aus in der Plist setzen, oder den Dienst entladen."
  hinweis "Log: ${HOME}/Library/Logs/teppich-paradies-stand-datei.log"
}

preisverlauf_einrichten() {
  schritt "Preisverlauf fuer den 30-Tage-Tiefstpreis, taeglich 3:20 (${PREISVERLAUF_LABEL})"
  vorlage_einrichten "${PREISVERLAUF_LABEL}" || return 1
  ok "Eingerichtet: taeglich 3:20; traegt die Preise ein und prueft Aktionen. Ohne KI, nur lesend gegen Shopify."
  if [[ ! -f "${HOME}/tp-dashboard/operations/scripts/preisverlauf.mjs" ]]; then
    fehlt "Das Skript fehlt in ~/tp-dashboard noch - erst main nachziehen (npm run -s betrieb:nachziehen -- --status)."
  fi
  hinweis "Probe: cd ~/tp-dashboard && node operations/scripts/preisverlauf.mjs --pruefen"
  hinweis "Log: ${HOME}/Library/Logs/teppich-paradies-preisverlauf.log"
}

betriebskennzahlen_einrichten() {
  schritt "Betriebskennzahlen, taeglich 6:50 (${BETRIEBSKENNZAHLEN_LABEL})"
  vorlage_einrichten "${BETRIEBSKENNZAHLEN_LABEL}" || return 1
  ok "Eingerichtet: taeglich 6:50; eine Zeile je Tag in betriebskennzahlen/verlauf.json. Ohne KI, nur lesend."
  if [[ ! -f "${HOME}/tp-dashboard/operations/scripts/betriebskennzahlen.mjs" ]]; then
    fehlt "Das Skript fehlt in ~/tp-dashboard noch - erst main nachziehen (npm run -s betrieb:nachziehen -- --status)."
  fi
  hinweis "Probe: cd ~/tp-dashboard && node operations/scripts/betriebskennzahlen.mjs"
  hinweis "Log: ${HOME}/Library/Logs/teppich-paradies-betriebskennzahlen.log"
}

google_antworten_einrichten() {
  schritt "Google-Bewertungen beantworten, Mo-Sa 9:10 und 15:10 (${GOOGLE_ANTWORTEN_LABEL})"
  mkdir -p "${HOME}/teppich-paradies-analyse/google-antworten"
  vorlage_einrichten "${GOOGLE_ANTWORTEN_LABEL}" || return 1
  ok "Eingerichtet: Vorpruefung ohne KI, Claude nur bei neuer Bewertung; 1-2 Sterne und Vorwuerfe nur als Entwurf."
  if [[ ! -f "${HOME}/tp-dashboard/operations/scripts/google-antworten.mjs" ]]; then
    fehlt "Das Skript fehlt in ~/tp-dashboard noch - erst main nachziehen (npm run -s betrieb:nachziehen -- --status)."
  fi
  if [[ ! -f "${HOME}/teppich-paradies-analyse/google-antworten/zugang.json" ]]; then
    fehlt "API-Zugang fehlt noch (Handgriff des Inhabers, operations/README.md Abschnitt 'Google-Bewertungen beantworten'). Bis dahin meldet der Dienst nur wartet-zugang."
  fi
  hinweis "Probe: cd ~/tp-dashboard && node operations/scripts/google-antworten.mjs --trocken"
  hinweis "Log: ${HOME}/Library/Logs/teppich-paradies-google-antworten.log"
}

herzschlag_einrichten() {
  schritt "Externer Herzschlag, alle 5 Minuten (${HERZSCHLAG_LABEL})"
  vorlage_einrichten "${HERZSCHLAG_LABEL}" || return 1
  ok "Eingerichtet: meldet alle 5 Minuten an den Cloudflare Worker tp-herzschlag. Ohne KI, nur lesen und melden."
  if [[ ! -f "${HOME}/tp-dashboard/operations/scripts/herzschlag.mjs" ]]; then
    fehlt "Das Skript fehlt in ~/tp-dashboard noch - erst main nachziehen (npm run -s betrieb:nachziehen -- --status)."
  fi
  if [[ ! -f "${HOME}/teppich-paradies-analyse/sekretaer/herzschlag-zugang.json" ]]; then
    fehlt "Worker noch nicht eingerichtet: node operations/scripts/herzschlag-worker-einrichten.mjs (legt herzschlag-zugang.json an). Bis dahin meldet der Dienst nur 'nicht eingerichtet'."
  fi
  hinweis "Probe: cd ~/tp-dashboard && node operations/scripts/herzschlag.mjs --trocken"
  hinweis "Log: ${HOME}/Library/Logs/teppich-paradies-herzschlag.log"
}

fahrten_einrichten() {
  schritt "GPS-Fahrten des Vortags abrufen, taeglich 9:20 (${FAHRTEN_LABEL})"
  # Ohne Skript im Dienst-Checkout oder ohne Zugang liefe der Dienst nur in eine Stoerung.
  if [[ ! -f "${HOME}/tp-dashboard/scripts/paj-fahrten.mjs" ]]; then
    fehler "Das Skript fehlt in ~/tp-dashboard noch - erst main nachziehen (npm run -s betrieb:nachziehen -- --status)."
    return 1
  fi
  if ! security find-generic-password -s tp-paj-gps >/dev/null 2>&1; then
    fehler "Der PAJ-Zugang fehlt im Schluesselbund (Dienst tp-paj-gps)."
    return 1
  fi
  vorlage_einrichten "${FAHRTEN_LABEL}" || return 1
  ok "Eingerichtet: taeglich 9:20 Uhr, nur lesend, ohne KI; Tagesdateien werden nach 90 Tagen geloescht."
  hinweis "Probe: cd ~/tp-dashboard && npm run -s fahrten:abrufen -- --tag JJJJ-MM-TT --trocken"
  hinweis "Log: ${HOME}/Library/Logs/teppich-paradies-fahrten.log"
}

worktrees_aufraeumen_einrichten() {
  schritt "Arbeitskopien woechentlich aufraeumen, sonntags 4:30 (${WORKTREES_LABEL})"
  vorlage_einrichten "${WORKTREES_LABEL}" || return 1
  ok "Eingerichtet: sonntags 4:30 Uhr; entfernt nur gemergte, saubere, seit 24 Stunden ruhende Kopien ohne laufenden Prozess. Ohne KI."
  if [[ ! -f "${HOME}/tp-dashboard/operations/scripts/worktrees-aufraeumen-dienst.mjs" ]]; then
    fehlt "Das Skript fehlt in ~/tp-dashboard noch - erst main nachziehen (npm run -s betrieb:nachziehen -- --status)."
  fi
  hinweis "Probe: cd ~/tp-dashboard && node operations/scripts/worktrees-aufraeumen-dienst.mjs --trocken"
  hinweis "Log: ${HOME}/Library/Logs/teppich-paradies-worktrees-aufraeumen.log"
}

erfolgsmeldung_einrichten() {
  schritt "Erfolgsmeldung der getakteten Dienste (dienst-status.mjs)"
  if [[ ! -f "${HOME}/tp-dashboard/operations/scripts/dienst-status.mjs" ]]; then
    fehler "Die Huelle fehlt in ~/tp-dashboard noch - erst main nachziehen (npm run -s betrieb:nachziehen)."
    return 1
  fi
  local namen
  namen="$("${NODE_PFAD}" --input-type=module -e "import { DIENST_HUELLEN } from '${REPO}/operations/lib/routinen.mjs'; console.log(DIENST_HUELLEN.map(d => d[0]).join(' '))")" || return 1
  local name
  for name in ${namen}; do
    hinweis "net.teppich-paradies.${name}"
    vorlage_einrichten "net.teppich-paradies.${name}" || return 1
  done
  ok "Eingerichtet; Status je Dienst unter ${HOME}/teppich-paradies-analyse/routinen/dienste/."
  # Belege-Eingang liest einen Dropbox-Ordner: Nur-online-Platzhalter kann launchd nicht laden (wie mail-entwuerfe).
  local eingang="${HOME}/Dropbox/Buchhaltung/Belege-Eingang"
  mkdir -p "${eingang}"
  if xattr -p com.dropbox.fp_hydration_policy "${eingang}" >/dev/null 2>&1; then
    ok "Dropbox-Ordner 'Buchhaltung/Belege-Eingang' ist offline verfuegbar."
  else
    fehlt "Einrichtungsschritt: Dropbox-Ordner 'Buchhaltung/Belege-Eingang' im Finder per Rechtsklick auf 'Offline verfuegbar' stellen."
  fi
  hinweis "Pruefen: npm run -s automationen:uebersicht"
}

if [[ "${1:-}" == "--erfolgsmeldung" ]]; then
  erfolgsmeldung_einrichten
  exit $?
fi
if [[ "${1:-}" == "--herzschlag" ]]; then
  herzschlag_einrichten
  exit 0
fi
if [[ "${1:-}" == "--fahrten" ]]; then
  fahrten_einrichten
  exit $?
fi
if [[ "${1:-}" == "--worktrees-aufraeumen" ]]; then
  worktrees_aufraeumen_einrichten
  exit 0
fi
if [[ "${1:-}" == "--google-antworten" ]]; then
  google_antworten_einrichten
  exit 0
fi
if [[ "${1:-}" == "--sekretaer-frage" ]]; then
  sekretaer_frage_einrichten
  exit 0
fi
if [[ "${1:-}" == "--sekretaer" ]]; then
  sekretaer_einrichten
  exit 0
fi
if [[ "${1:-}" == "--stand-datei" ]]; then
  stand_datei_einrichten
  exit 0
fi
if [[ "${1:-}" == "--betriebskennzahlen" ]]; then
  betriebskennzahlen_einrichten
  exit 0
fi
if [[ "${1:-}" == "--preisverlauf" ]]; then
  preisverlauf_einrichten
  exit 0
fi
if [[ "${1:-}" == "--whatsapp-dolmetscher" ]]; then
  whatsapp_dolmetscher_einrichten
  exit 0
fi
if [[ "${1:-}" == "--sendungswaechter" ]]; then
  sendungswaechter_einrichten
  exit 0
fi
if [[ "${1:-}" == "--kettel-whatsapp" ]]; then
  kettel_whatsapp_einrichten
  exit 0
fi
if [[ "${1:-}" == "--zugaenge" ]]; then
  zugaenge_einrichten
  exit 0
fi
if [[ "${1:-}" == "--abwesenheit" ]]; then
  abwesenheit_einrichten
  exit 0
fi
if [[ "${1:-}" == "--postfach-zustellung" ]]; then
  postfach_zustellung_einrichten
  exit 0
fi
if [[ "${1:-}" == "--mail-entwuerfe" ]]; then
  mail_entwuerfe_einrichten
  exit 0
fi
if [[ "${1:-}" == "--sammeldatei" ]]; then
  sammeldatei_einrichten
  exit 0
fi
if [[ "${1:-}" == "--spiegel-waechter" ]]; then
  spiegel_waechter_einrichten
  exit 0
fi
if [[ "${1:-}" == "--gel-diesel" ]]; then
  gel_diesel_einrichten
  exit 0
fi
if [[ "${1:-}" == "--postfach-entwuerfe" ]]; then
  postfach_entwuerfe_einrichten
  exit 0
fi
if [[ "${1:-}" == "--nur-sicherung" ]]; then
  sicherung_einrichten
  exit 0
fi
if [[ "${1:-}" == "--nur-nachziehen" ]]; then
  nachziehen_einrichten
  exit 0
fi

if [[ "${1:-}" == "--routinen" ]]; then
  routinen_einrichten
  exit 0
fi

# --- 1. Dashboard-Dienst -----------------------------------------------
schritt "1/2  Dashboard-Dienst (${DASHBOARD_LABEL})"
if [[ ! -f "${DASHBOARD_PLIST}" ]]; then
  fehlt "Keine Plist unter ${DASHBOARD_PLIST} gefunden."
  hinweis "Laut Auftrag liegt sie dort bereits vorbereitet - falls nicht, siehe"
  hinweis "docs/control-center/ARCHITEKTUR.md Abschnitt 1c fuer die manuelle Einrichtung."
else
  if launchctl list "${DASHBOARD_LABEL}" >/dev/null 2>&1; then
    ok "Laeuft bereits (launchctl list ${DASHBOARD_LABEL})."
  else
    hinweis "Geladen, aber nicht aktiv - lade neu."
    launchctl unload "${DASHBOARD_PLIST}" >/dev/null 2>&1 || true
    launchctl load "${DASHBOARD_PLIST}"
    ok "Geladen: ${DASHBOARD_PLIST}"
  fi
  hinweis "Log: $(grep -A1 StandardOutPath "${DASHBOARD_PLIST}" | tail -1 | sed -e 's/<string>//' -e 's|</string>||' -e 's/^\s*//')"
fi

# --- 2. Sync-Dienst -------------------------------------------------------
schritt "2/2  Sync-Dienst (${SYNC_LABEL})"

# Dieselbe Pruefung wie der Dienst selbst (operations/sync/zugang.mjs) - kein
# eigenes grep: .env.local darf `KEY=wert` oder `export KEY='wert'` enthalten,
# und Platzhalter zaehlen nicht. Gibt nur ja/nein aus, nie einen Wert.
ZUGANG_VORHANDEN=0
ZUGANG_GRUND=""
ZUGANG_ART="$(cd "${REPO}" && "${NODE_PFAD}" --input-type=module -e '
import { ladeEnvLocal } from "./operations/sync/zugang.mjs";
const e = ladeEnvLocal();
if (/^atkn_/.test(e.SHOPIFY_ADMIN_TOKEN || "") && !(e.SHOPIFY_CLIENT_ID && e.SHOPIFY_CLIENT_SECRET)) console.log("atkn");
else if (e.SHOPIFY_CLIENT_ID && e.SHOPIFY_CLIENT_SECRET) console.log("client");
else if (e.SHOPIFY_ADMIN_TOKEN) console.log("token");
else console.log("keiner");
' 2>/dev/null || echo keiner)"
case "${ZUGANG_ART}" in
  client) ZUGANG_VORHANDEN=1; ZUGANG_GRUND="SHOPIFY_CLIENT_ID/SHOPIFY_CLIENT_SECRET in .env.local" ;;
  token)  ZUGANG_VORHANDEN=1; ZUGANG_GRUND="SHOPIFY_ADMIN_TOKEN in .env.local" ;;
  atkn)   ZUGANG_GRUND="SHOPIFY_ADMIN_TOKEN in .env.local beginnt mit atkn_ - das ist ein Automatisierungstoken OHNE Admin-GraphQL-Zugriff, zaehlt nicht als Zugang." ;;
esac

if [[ "${ZUGANG_VORHANDEN}" -eq 0 ]]; then
  fehlt "Kein Shopify-Zugang gefunden (.env.local: SHOPIFY_ADMIN_TOKEN oder SHOPIFY_CLIENT_ID/SHOPIFY_CLIENT_SECRET)."
  [[ -n "${ZUGANG_GRUND}" ]] && hinweis "${ZUGANG_GRUND}"
  hinweis ""
  hinweis "Der Sync-Dienst wird deshalb NICHT installiert - ohne Zugang wuerde er"
  hinweis "alle 60 Sekunden neu starten und immer dieselbe Fehlermeldung loggen."
  hinweis ""
  hinweis "So richtest du den Zugang ein (einmalig, nur der Inhaber):"
  hinweis "  1. Im Dev Dashboard die App oeffnen, Bereiche setzen, im Shop installieren"
  hinweis "     (Schritte: operations/README.md, Abschnitt \"Zugang einrichten\")."
  hinweis "  2. In ${ENV_DATEI} zwei Zeilen eintragen:"
  hinweis "       SHOPIFY_CLIENT_ID=..."
  hinweis "       SHOPIFY_CLIENT_SECRET=..."
  hinweis "  3. Pruefen: npm run operations:verbindung"
  hinweis "  4. Dieses Skript erneut ausfuehren: bash operations/scripts/dienste-einrichten.sh"
else
  ok "Zugang gefunden (${ZUGANG_GRUND})."
  # Erst pruefen, dann installieren: ein Dienst mit falschem Schluessel oder
  # fehlenden Bereichen liefe an, ohne je Daten zu liefern.
  if ! (cd "${REPO}" && "${NODE_PFAD}" operations/scripts/verbindung-pruefen.mjs); then
    fehlt "Die Verbindungspruefung meldet ein Problem (siehe oben). Der Sync-Dienst wird trotzdem eingerichtet -"
    hinweis "lesbare Quellen bleiben frisch, die uebrigen melden im Dashboard, was fehlt."
  fi
  if [[ -f "${SYNC_PLIST}" ]] && launchctl list "${SYNC_LABEL}" >/dev/null 2>&1; then
    ok "Sync-Dienst laeuft bereits (launchctl list ${SYNC_LABEL})."
  else
    hinweis "Erzeuge ${SYNC_PLIST} aus der Vorlage ..."
    sed -e "s#__HOME__#${HOME}#g" \
        -e "s#__REPO_PFAD__#${REPO}#g" \
        -e "s#__NODE_PFAD__#${NODE_PFAD}#g" \
        "${SYNC_VORLAGE}" > "${SYNC_PLIST}"
    launchctl unload "${SYNC_PLIST}" >/dev/null 2>&1 || true
    launchctl load "${SYNC_PLIST}"
    ok "Installiert und geladen: ${SYNC_PLIST}"
    hinweis "Log: ${HOME}/Library/Logs/teppich-paradies-sync.log"
  fi
fi

schritt "Zusammenfassung"
launchctl list | grep -E "${DASHBOARD_LABEL}|${SYNC_LABEL}" || hinweis "Kein Dienst geladen."
hinweis "Sicherung separat uebernehmen: bisherigen Claude-Zeitplan pausieren, dann dieses Skript mit --nur-sicherung ausfuehren."
echo
