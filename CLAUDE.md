# TeppichParadies — Claude Code

@AGENTS.md

Alles Verbindliche steht in `AGENTS.md` (gilt fuer Claude und Codex) und wird
oben eingebunden. Hier steht nur, was Claude Code zusaetzlich betrifft.

## Sitzung

- **Hauptmodell** kommt aus `~/.claude/settings.json`; Modellwahl: `AGENTS.md`, „Grundsaetzliche Arbeitsweise“.
- **Sitzungen im Repository starten**, nicht auf dem Schreibtisch oder im
  Home-Ordner — sonst fehlen Hooks, Skills und das Projekt-Gedaechtnis.
  App-Worktrees liegen unter `.claude/worktrees/`; die Regeln zu Arbeitskopien
  (eine Aufgabe = ein Worktree, Hauptcheckout nie bearbeiten) stehen in `AGENTS.md`.
- **Grosse Ausgaben aus dem Kontext halten:** breite Suchen ueber viele Dateien
  an einen Subagenten geben; gefiltert statt roh
  (`npm run -s kurz -- themes-query | themes | push | worktrees`);
  `live-theme.json` nur per `jq '{live,preview,fallback,arbeit}'` lesen
  (die Retired-Liste ist lang).
- **Uebergabe** an die naechste Sitzung: `npm run -s handoff`.

## Skills

| Skill | Wann |
|---|---|
| `deploy` | „deploy“, „live stellen“, Gate-Abbrueche, bevor etwas in ein Theme gepusht wird |
| `control-center` | Dashboard (`docs/ai-dashboard/`), `issues.json`, `npm run task` |
| `produktimport` | neue Produkte aus Lieferantenquellen, Schreibzugriff (`shopify-daten.md`) |
| `lieferant-a-recherche` | Artikel- und Farbnummern bei Lieferant A belegt klaeren |
| `shopify-massendaten` | viele Metafelder/Tags auf einmal, mit Plan und Rollback; GraphQL-Fallen der Admin-API (falsche Felder, gesperrte Mutationen) |
| `raumbilder-recherche` | Produkte ohne Raumbild: Hersteller hinter dem Lieferantenprodukt finden, farbgenaue Raumbilder aus erlaubten Quellen suchen |
| `restrollen-bilder` | Zusatzbilder fuer Restrollen (Kante mit Lupe, Kettelkante, weiter weg): echte Fotopixel plus Gemini-Hintergrund, Sichtfreigabe, Upload |
| `theme-regeln` | vor jeder Theme-Aenderung: Bloecke/Schemata, fertige Funktionen, Menue, Produktkarten, UX/Design, Bilder, Schrift/Rot, Testumfang |
| `preislogik` | Preise, Streich-/Vergleichspreise, Aktionen, Fussleiste, Paketprodukte (€/m²), Vinyl-Preisfilter |
| `werkzeuge` | alle `npm run`-Guards, Doctors und Pruefungen mit Zweck und Zeitpunkt |
| `theme-audit` | nur lesendes Audit (Performance, SEO, JSON-LD, KI-Abrufbarkeit, App-Last) ergaenzend zu den Guards; Bericht nach `docs/audits/` |
| `codex` | „frag Codex“, zweite Meinung, Diff/Plan gegenlesen, Review-Blick vor kritischen Merges (`npm run -s ki:frag`) |
| `tp-ship` | `/tp-ship <PR-Nummer>`, „merge #N“: Freigabe fuer genau diesen PR - Review bei kritischen Aenderungen, CI, `deploy:frei`, Merge-Commit, `pr:doctor`, Theme-/Dashboard-Deploy, eigene Arbeitskopie entfernen |
| `dirigent` | nur auf Zuruf („/dirigent“, „Dirigentenmodus“): Betrieb aufnehmen, nach P0–P4 ordnen, selbst umsetzen, Fragen buendeln; immer nur eine Sitzung |
| `handoff` | „Uebergabe“, „handoff“, „Prompt fuer neuen Chat“, Kontext wird voll und viel ist offen: `npm run -s handoff` ergaenzen und als einen Block ausgeben |

## Review

Kein Pflicht-Review. Fuer die in `AGENTS.md` genannten kritischen Aenderungen
vor dem Merge den PR pruefen lassen: Codex mit `npm run -s ki:frag -- review <PR>`
(an den Head-Commit gebunden, vor dem Merge `review-stand <PR>`) oder
`/code-review` als Claude-Pruefung. Ablauf allein/mit Codex, Rundenlimit und
Kontingent: Skill `codex`, Abschnitt „Zusammenarbeit Claude und Codex“.

## Hooks und Berechtigungen

Claude arbeitet ohne Rueckfragen (Entscheidung Ahmet, 2026-09-11); die Grenzen
aus `AGENTS.md` gelten trotzdem. **Keine `permissions.ask`-Regeln anlegen** —
sie fragen in jedem Modus nach. Harte Grenzen gehoeren als `deny` in
`.claude/hooks/git-gh-guard.mjs`. Aktive Hooks: Guards fuer git/gh, Theme-Loeschen
und Deploy-Befehle, Shopify-MCP-Mutationen (Loeschen, Fallback-Theme), Gedaechtnis-Sync (Start/Ende), Kurzstand des Control Centers
(jede Sitzung) und Projektzustand in Remote-Sessions. Details: `.claude/README.md`.

In Remote-Sessions (claude.ai/code) ist die Storefront per Egress-Policy
gesperrt: dort nur `node workflow/cli.mjs validate --static`, Deploys laufen lokal.
