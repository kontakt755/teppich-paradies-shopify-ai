---
name: codex
description: Direkt mit Codex (OpenAI, lokal mit ChatGPT angemeldet) sprechen und Codex als Projektleiter Claude beauftragen lassen (Schnittstelle in beide Richtungen: Frage, Review, Umsetzung, Hintergrundauftraege, Mac-Dienst ki:bruecke). Frage stellen, Rueckfragen im selben Gespraech, Diff oder Plan gegenlesen lassen. Verwenden bei "Claude soll das umsetzen" aus Codex, bei "frag Codex", "Codex soll draufschauen", "zweite Meinung von Codex", "besprich das mit Codex", fuer den Review-Blick vor dem Merge kritischer PRs (Preise, SKUs, Varianten, Massenimporte, Checkout, Deploy-Kette) und wenn eine Annahme gegen eine zweite KI geprueft werden soll.
---

# Mit Codex sprechen

Codex laeuft als Kommandozeile aus der ChatGPT-App
(`/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex`, nicht im
PATH), angemeldet mit dem ChatGPT-Konto. Kein API-Key, nichts im Repository.
Das Skript `scripts/ki-austausch.mjs` findet die CLI selbst
(sonst `CODEX_BIN` setzen) und merkt sich die Gespraeche.

## Shopanalyse mit Gemini

Wähle die passendste Teilfrage. Für mobile Bedienung nutze `mobil`, für Suchintention `seo`, für Herstellerangaben `produkt`, für Fehlersuche `code`, für sichtbare Bildqualität `bild` und für Wettbewerber `vergleich`. Nur Quellen angeben, die Gemini tatsächlich lesen darf. Fehlende Bild- oder Quellenzugriffe offen benennen.

```bash
npm run -s ki:frag -- status
npm run -s ki:frag -- analyse mobil raumliste "Prüfe die Bedienung beim Laden in assets/tp-raummass.js"
npm run -s ki:frag -- weiter gemini --faden analyse-raumliste "Welcher Test deckt das ab?"
```

Je Auftrag eigenes Thema (kleine Buchstaben, Ziffern, Bindestrich, maximal 48 Zeichen). Bereinigten Diff bei Bedarf über stdin übergeben. Für unabhängige Arbeit mit `--hintergrund` starten und die ausgegebene ID mit `npm run -s ki:frag -- warten <id> --bis 900` abholen. Die Analyse nutzt das automatisch erkannte Gemini-High-Modell im Planmodus. Keine weiteren Modelloptionen nötig.

## Aufruf

```bash
npm run -s ki:frag -- codex "FRAGE"                  # neues Gespraech
npm run -s ki:frag -- weiter codex "RUECKFRAGE"      # dasselbe Gespraech fortsetzen
git diff origin/main...HEAD | npm run -s ki:frag -- codex --faden pr-1234 "Reviewe diesen Diff auf Fehler."
npm run -s ki:frag -- faeden                          # gemerkte Gespraeche
npm run -s ki:frag -- gemini "FRAGE"                  # Gemini (lokale CLI agy), nur lesend; auch: weiter gemini
```

- Codex laeuft **nur lesend** (`--sandbox read-only`, auch beim Fortsetzen) in
  der aktuellen Arbeitskopie und kennt `AGENTS.md`. Er darf Dateien lesen und
  lesende Befehle ausfuehren, aber nichts schreiben. Einzige Ausnahme ist
  `umsetzen` (unten) in einer eigenen Kopie.
- `--faden <name>` fuer parallele Gespraeche (z. B. je PR), sonst heisst das
  Gespraech `codex` und wird beim naechsten neuen ueberschrieben.
- `--aufwand low|medium|high|xhigh` setzt die Denktiefe; Standard ist die
  Einstellung aus `~/.codex/config.toml` (sehr hoch, also langsam). Fuer kurze
  Rueckfragen `--aufwand low`.
- Bash-Timeout auf 600000 ms setzen; lange Reviews im Hintergrund laufen lassen.
- Die Antwort steht auf stdout, der Hinweis zum Fortsetzen auf stderr.
- Die andere KI bekommt keine Zugangsdaten aus der Umgebung: Variablen mit
  TOKEN/SECRET/PASSWORD/PASSWORT/KENNWORT/API_KEY/COOKIE oder `*_KEY`/`*_PASS`
  im Namen und alle `SHOPIFY_*`, `GH_*`,
  `GITHUB_*`, `LEXWARE_*`, `SUMUP_*`, `AWS_*` sowie `SSH_AUTH_SOCK` werden
  entfernt (Codex behaelt nur seine eigenen `OPENAI_*`/`CODEX_*`).

## PR-Review mit festem Pruefgegenstand

```bash
npm run -s ki:frag -- review 1234                    # Review des aktuellen PR-Heads
npm run -s ki:frag -- review 1234 "Runde 2: bitte P2 aus Runde 1 nachpruefen"
npm run -s ki:frag -- review-stand 1234              # Exit 0 nur, wenn das letzte Review zum Head passt
```

- `review` holt Head-Commit und Diff per `gh`, bricht ab, wenn sich der Head
  dabei aendert, und laesst Codex immer in einer eigenen, frischen Kopie genau
  dieses Commits pruefen (temporaerer Worktree
  `.claude/worktrees/_pruefung-pr<N>-<sha8>`, danach entfernt; nie in der
  eigenen Arbeitskopie, die uncommittete Aenderungen haben kann). Gibt es die
  Kopie schon, bricht es ab. Ergebnis:
  `.git/ki-austausch/reviews/pr-<N>-<sha12>.md` mit Kopfzeile (PR, Commit,
  Runde, Zeit) und Befundzeile (P1/P2/P3).
- Folgerunden bekommen die Befunde der vorigen Runde mitgeschickt; Codex prueft
  zuerst, ob sie behoben sind. Ab Runde 4 warnt das Skript: dann die Ursache
  klaeren statt weiterzudrehen (Abschnitt „Zusammenarbeit Claude und Codex“ unten).
- Haelt Codex das Antwortformat nicht ein (z. B. „Pruefung nicht moeglich“),
  zaehlt das nicht als Review und nicht als Runde: Rohtext unter
  `…-unverwertbar.txt`, Exit 1.
- `review-stand` meldet `aktuell` (Exit 0) oder `offen` (Review passt, aber
  mit P1 - beheben oder den Benutzer entscheiden lassen), `ungueltig`,
  `veraltet` (neuer Commit seit dem Review), `fehlt` (alle Exit 1).
- `weiter codex --faden pr-<N>` setzt das Gespraech fort, liest dann aber die
  eigene Arbeitskopie - die Pruefkopie ist schon entfernt.
- Eine freie Frage mit Diff per stdin (`codex --faden …`) ist eine zweite
  Meinung, aber kein an einen Commit gebundenes Review.

## Schnittstelle Codex ↔ Claude (seit 2026-12-14, beide Richtungen gleich gebaut)

Codex kann Claude genauso beauftragen wie Claude Codex: Frage, Review, Umsetzung, Korrekturrunde.
Claude laeuft ueber die eigenstaendige CLI (`~/.local/bin/claude`) mit dem Max-Abo, nie ueber einen
API-Key (`ANTHROPIC_API_KEY` und alle Zugangsdaten werden aus der Umgebung des Kindes entfernt).
Ist sie nicht angemeldet, meldet das Skript "Anmeldung fehlt": einmal `claude` im Terminal, `/login`.

**Rollen (Kontingent):** Codex fuehrt: Projektleitung, Strategie, anspruchsvolle Analyse, Priorisierung, Abnahme.
Claude setzt um: Programmieren, Fehlersuche, Tests, grosse Codeanalyse. Wiederkehrendes ohne KI als Skript.
Standardmodell fuer Claude ist `opus` (Benutzer 2026-12-22); `--modell`/`TP_KI_CLAUDE_MODELL` aendern das.

```bash
# Codex -> Claude, alles ueber dasselbe Skript (Claude -> Codex: gleiche Befehle, Ziel codex)
npm run -s ki:frag -- claude "FRAGE"                         # Analyse/Zweitmeinung, Plan-Modus, nur lesend
npm run -s ki:frag -- weiter claude --faden NAME "RUECKFRAGE" # Gespraech fortsetzen
npm run -s ki:frag -- umsetzen THEMA --durch claude "ZIEL, ABNAHME, DATEIEN"   # Programmierung, Runde 1
npm run -s ki:frag -- umsetzen THEMA --durch claude "Korrektur: ..."          # Runde 2 und 3, gleiche Kopie und Sitzung
npm run -s ki:frag -- review 1234 --durch claude             # Claude prueft den PR-Diff (Befunde P1-P3)
npm run -s ki:frag -- review-stand 1234 --durch claude       # gilt das Claude-Review noch fuer den Head?
# Ohne offenes Terminal: Auftrag im Hintergrund, Ergebnis spaeter abholen
ID=$(npm run -s ki:frag -- umsetzen THEMA --durch claude --hintergrund "AUFTRAG")
npm run -s ki:frag -- status                  # letzte Auftraege; mit ID: Details
npm run -s ki:frag -- warten $ID --bis 900    # bis Ende warten, dann Ergebnis (Exit 0 fertig, 2 laeuft noch, 3 Kontingent, 4 Tagesgrenze, 1 sonst)
npm run -s ki:frag -- ergebnis $ID            # Ergebnis eines beendeten Auftrags
npm run -s ki:frag -- abbrechen $ID           # laufenden Auftrag beenden
```

**Wie Claude arbeitet:** Jeder Lauf (Frage, Review, Umsetzung) startet mit nur den Benutzereinstellungen, in der Bash-Sandbox, ohne WebFetch/WebSearch und ohne MCP, mit `TP_AGENT_LOOP_ACTIVE=1` und den Schutz-Hooks aus dem Hauptcheckout (der Plan-Modus allein sperrt Bash nicht). Fragen laufen im Plan-Modus (Claude schreibt dann nicht; Bash koennte hoechstens im Arbeitsordner schreiben, nie committen). Umsetzen in `.claude/worktrees/claude-<thema>` auf
`claude/<thema>-<datum>` von `origin/main` (`npm ci` schon gelaufen): `acceptEdits` (native Edit/Write nur in der Kopie), Bash schreibt nur in dieser Kopie, kein Netz;
der Hook `git-gh-guard` verbietet commit, push, PR und Merge. Die Schutz-Hooks fuer Bash (git/gh, Theme-Loeschen,
Shopify-CLI, Deploy) kommen per `--settings` aus dem Hauptcheckout, nie aus der Kopie. AGENTS.md liest Claude auf
Anweisung im Auftragskopf selbst. Claude endet mit Geaendert / Getestet / Offen / PR-Titel / PR-Text; die Antwort und
ein Hinweis auf Kopie und Branch stehen im Ergebnis. Der Hauptcheckout bleibt unberuehrt. Reviews durch Claude laden ebenfalls nie die Hooks des geprueften PR-Codes. Die Sitzungs-ID kennt das Skript erst am Ende eines Laufs: nach Zeitlimit oder Abbruch beginnt die naechste `umsetzen`-Runde eine neue Claude-Sitzung in derselben Kopie (der Stand liegt in den Dateien), `weiter claude` ebenso.

**Ablauf einer Programmieraufgabe (Projektleiter = beauftragende KI):** `umsetzen ... --hintergrund` →
`warten` → `git -C <kopie> diff` selbst lesen → dort `npm run -s pruefen` → Korrektur als naechste Runde
(hoechstens drei, danach ist die Ursache zu klaeren) → committen („Umgesetzt von Claude, geprueft von
Codex“), pushen, PR mit PR-Titel/-Text aus der Antwort → Merge nach `tp-ship`. Review vor kritischen Merges
bleibt `review <pr>` durch die jeweils andere KI. Nie fuer Arbeit mit Wirkung nach aussen (Shopify, Mails, Deploys).

**Register und Schutz** (`scripts/ki-auftraege.mjs`, Dateien unter `.git/ki-austausch/auftraege/`): jeder
Auftrag hat ID, Status (wartet, laeuft, fertig, fehler, kontingent, zeitlimit, abgebrochen, unterbrochen),
Prozess, Ergebnisdatei. Verweigert werden: Umsetzung oder Hintergrundauftrag aus einer KI-Sitzung heraus
(`TP_KI_TIEFE` ≥ 1, kein Ping-Pong), doppelte Bearbeitung desselben Themas, mehr als 2 gleichzeitige
Auftraege (`TP_KI_MAX_PARALLEL`), mehr als 24 je Ziel-KI und 24 Stunden (`TP_KI_MAX_TAG`, Exit 4),
derselbe Text binnen 10 Minuten an dieselbe KI, mehr als 3 Umsetzungsrunden (Ausnahme nur `TP_KI_RUNDEN_FREI=1`).
Zeitlimit 15 Minuten (Fragen) bzw. 60 Minuten (Umsetzen). Nach Neustart oder Absturz steht ein Auftrag auf
`unterbrochen` (`status` zeigt es); fortsetzen mit `weiter` bzw. der naechsten `umsetzen`-Runde.

**Mac-Dienst fuer Codex ohne Prozess- und Schreibrechte** (`scripts/ki-bruecke.mjs`, LaunchAgent
`net.teppich-paradies.ki-bruecke`, startet bei der Anmeldung und nach Neustart, KeepAlive). Codex mit
`danger-full-access` (die Voreinstellung in `~/.codex/config.toml`) braucht ihn nicht und ruft `ki:frag`
direkt; in einer Sandbox (`workspace-write`) scheitert `ki:frag` am Schreibzugriff auf `.git` und
`ki:bruecke` ist der Weg. Der Dienst ist keine Shell: er nimmt nur Auftragsdateien nach festem Schema aus
`/tmp/tp-ki-bruecke-<uid>` (Modus 0700, nur eigene Dateien, bis 24 KB) und startet damit `ki-austausch`;
Text geht ueber stdin, Argumente baut er selbst.

```bash
npm run -s ki:bruecke -- senden frage "FRAGE" [--faden n] [--weiter] [--modell sonnet|opus|haiku] [--bis 900]
npm run -s ki:bruecke -- senden umsetzen THEMA "AUFTRAG" [--hintergrund]   # Claude setzt in claude-THEMA um
npm run -s ki:bruecke -- senden review 1234 ["Zusatz"]
npm run -s ki:bruecke -- senden status|abbrechen AUFTRAGS-ID
npm run -s ki:bruecke -- senden deploy SHA "Freigabe woertlich" [--nur pruefen|preview|live]   # Deploy-Kette, Skill `deploy`
npm run -s ki:bruecke -- ergebnis JOB-ID        # Antwort eines mit --hintergrund gesendeten Auftrags
npm run -s ki:bruecke -- pruefen                # laeuft der Dienst? (Exit 0)
bash operations/scripts/ki-bruecke-einrichten.sh [--entfernen | --neu]   # einrichten, entfernen, neu starten
```

Log: `~/Library/Logs/teppich-paradies-ki-bruecke.log`. Das alte `~/Developer/tp-claude-dialog` (Terminal,
Rueckfrage j/N je Frage) ist damit ueberholt.

## Regeln

- Codex ist eine zweite Meinung, keine Quelle. Aussagen ueber Produktdaten,
  Preise oder Shopify-Zustand vor dem Weitergeben selbst pruefen.
- Keine Secrets, Kundendaten, Rabattcodes oder echten Lieferantennamen in die
  Frage (Pseudonyme wie im Repository).
- Antwort zusammenfassen und kennzeichnen ("Codex meint: ..."); wo Claude
  anderer Meinung ist, das sagen und begruenden.
- Arbeit, die Dateien aendert, nur ueber `umsetzen` vergeben (unten bzw. `--durch claude`), sonst
  bleibt sie eine Uebergabe (`Zusammenarbeit/` im Vault, nur auf ausdruecklichen Auftrag).

## Codex setzt um

```bash
npm run -s ki:frag -- umsetzen einstieg-rest "Ziel ... Abnahme: ... Dateien: ..."   # Runde 1
npm run -s ki:frag -- umsetzen einstieg-rest "Korrektur: ..."                       # Runde 2, gleiche Kopie
```

- Runde 1 legt `.claude/worktrees/codex-<thema>` auf einem neuen Branch
  `codex/<thema>-<datum>` von `origin/main` an und installiert dort
  `node_modules` (`npm ci`, ausserhalb der Sandbox). Codex laeuft mit
  `--sandbox workspace-write`: schreibt nur in dieser Kopie, kein Netz
  (ausdruecklich `network_access=false`), keine Zugangsdaten, kein Commit (die
  Git-Daten liegen ausserhalb der Kopie; `git commit` scheitert am `index.lock`,
  geprueft 2026-10-24).
- Codex endet mit „Geaendert / Getestet / Offen“; das Skript nennt die Zahl der
  geaenderten Dateien (keine -> Exit 1).
- Danach Claude: `git -C <kopie> diff` lesen, in der Kopie `npm run -s pruefen`,
  committen („Umgesetzt von Codex, geprueft von Claude“), pushen, PR. Ab der
  vierten Runde warnt das Skript.
- Nicht fuer Shopify-, Mail-, Deploy- oder andere Arbeit mit Wirkung nach aussen.

## Stoerungen

- "Codex-CLI nicht gefunden": ChatGPT-App fehlt oder liegt woanders; `CODEX_BIN` setzen.
- Anmeldefehler bei Codex: Benutzer startet die ChatGPT-App bzw. `codex login`.
- Kontingent erschoepft: das Skript erkennt Limit-/429-Meldungen und endet mit
  **Exit 3**. Nicht wiederholen - Stand sichern (`npm run -s handoff`), allein
  weiterarbeiten oder aufhoeren und den Benutzer informieren. Kritische Merges
  dann mit `/code-review` auf Stufe high und Bestaetigung (AGENTS.md, „Review“).

## Zusammenarbeit Claude und Codex

Aus `AGENTS.md` hierher verschoben; die allgemeinen Punkte (nacheinander, Ausgangsstand, fertig heißt belegt, Retries) stehen weiter dort.

- **Die Sitzung, in der der Benutzer arbeitet, führt** (Claude, oder Codex als Projektleiter, Benutzer 2026-12-14): klärt den Auftrag, entscheidet, wer umsetzt und wer prüft, führt Ergebnisse zusammen und berichtet. Der Benutzer ist kein Bote: was die führende KI per `ki:frag` selbst fragen oder beauftragen kann, tut sie selbst. Für Programmierung ist Claude die bevorzugte Umsetzerin (`--durch claude`), für Strategie, Priorisierung und Abnahme Codex; einfache Wiederkehrer laufen als Skript ohne KI.
- **Standard ist allein:** planen → umsetzen → testen → den eigenen Diff kritisch gegenlesen. Diese Selbstprüfung wird als solche benannt. Codex kommt dazu, wenn ein zweiter Blick etwas bringt: Review vor kritischen Merges (`AGENTS.md`, „Review“), eine strittige Annahme, ein Plan mit großer Wirkung.
- **Codex setzt um** (Freigabe Benutzer 2026-10-24), wenn eine Aufgabe klar abgegrenzt ist und eine unabhängige Prüfung durch Claude lohnt: `npm run -s ki:frag -- umsetzen <thema> "Auftrag"` mit Ziel, Abnahmekriterien und Dateien. Codex ändert nur Dateien in seiner eigenen, frischen Arbeitskopie (`.claude/worktrees/codex-<thema>`, ohne Netz und Zugangsdaten) und committet nicht. Die beauftragende KI liest den Diff, testet (`npm run -s pruefen`), committet mit dem Hinweis „Umgesetzt von Codex, geprüft von Claude“ (umgekehrt bei `--durch claude`), pusht und öffnet den PR; Korrekturen laufen als weitere Runde in derselben Kopie. Das Review vor kritischen Merges macht dann Claude (`/code-review`), nicht Codex am eigenen Ergebnis. Nie für Arbeit mit Wirkung nach außen (Shopify, Mails, Deploys) — die bleibt bei Claude.
- **Höchstens drei Review-Runden je PR** (das Skript warnt ab der vierten). Danach nicht weiterdrehen, sondern die Ursache benennen (Auftrag unklar, falscher Prüfgegenstand, echter Zielkonflikt) und dem Benutzer vorlegen.
- **Kontingent erschöpft** (`ki:frag` endet mit Exit 3, oder das eigene Limit naht): nicht wiederholen. Stand sichern — Zwischenstand als Commit auf den Branch, `npm run -s handoff` — und allein weiterarbeiten oder dort aufhören. Kritische Merges dann wie in `AGENTS.md` unter „Review“ beschrieben.
