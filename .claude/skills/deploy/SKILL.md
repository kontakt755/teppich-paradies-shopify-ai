---
name: deploy
description: Theme-Aenderungen von main ueber Preview ins Live-Theme bringen (workflow:doctor, workflow:preview, workflow:live), Theme gegen Repository abgleichen (theme:diff), Wegwerf-Themes (workflow:scratch), Grenzen in Remote-Sessions. Verwenden bei "deploy", "live stellen", "push das raus", bei Gate-Abbruechen und bevor irgendetwas in ein Theme gepusht wird.
---

# Deploy-Kette

Die Punkte 4 und 5 aus `AGENTS.md` („Was hier immer wieder schiefging“) gelten weiter; Live-Theme nur ueber `domains/shopify/live-theme.json` bestimmen.

## Preview-Theme

**4. Nie von Hand ins Preview-Theme pushen.**
Das Live-Gate verlangt `previewDiffCount === 0`, also Preview exakt gleich
`origin/main`. Ein Direktpush erzeugt die Drift, die `PREVIEW_DRIFT` abfangen soll.
Zwischenstaende und Ausprobieren gehen ausschliesslich ins Arbeitstheme
(`arbeit` in `domains/shopify/live-theme.json`, nur mit `--only`) oder in ein
eigenes Development-Theme (`theme push --development --development-context
<branch>`). Das Arbeitstheme ist nie Preview-Ziel und wird nie publiziert.

## Deploy-Kette

```
Branch → PR → main → workflow:preview (unpublished Theme) → workflow:live
```

Preview und Live verlangen `branch === main && head === origin/main` und einen
sauberen Working Tree. Dafuer gibt es **einen** Deploy-Worktree, der `main`
ausgecheckt hat (vor dem Lauf `git pull --ff-only`); vorhandenen nutzen
(`git worktree list | grep '\[main\]'`), sonst
`git worktree add ~/Developer/tp-deploy main`. Nie im Hauptcheckout deployen:
der steht losgelöst auf `origin/main`, und der Lauf schreibt Evidence-Dateien. Live zusaetzlich passende Preview-Evidence und explizite
Freigabe. **Die Kette darf der Agent eigenstaendig durchlaufen**, sobald der
Nutzer einen Deploy verlangt („deploy", „live stellen", „push das raus") — die
Freigabe-Flags sind Teil des Befehls, keine zweite Bestaetigung:

```
npm run workflow:doctor                     # zuerst - meldet alle Blocker auf einmal
node workflow/cli.mjs preview --theme-id <id> --approve-preview --p0 0 --p1 0
node workflow/cli.mjs live --theme-id <id> --approve-live --approval-text "PUBLISH LIVE" --execute --p0 0 --p1 0
```

**Deploy-Fenster: waehrend des Deploys merged niemand nach `main`.** `preview`
oeffnet `.workflow/deploy-fenster.json` in der Deploy-Arbeitskopie, `live`
schliesst es am Ende (auch bei Abbruch; eine gescheiterte Preview schliesst es
selbst). Solange es offen ist (hoechstens 60 Minuten) oder eine
`workflow preview|live`-Sperre laeuft, verweigert `.claude/hooks/git-gh-guard.mjs`
`gh pr merge` und `git push ... main`; `npm run -s deploy:frei` zeigt den Stand.
Grund: am 2026-10-08 brach Live dreimal mit `LIVE_SOURCE` ab, weil andere
Sitzungen waehrend der Preview gemergt hatten. Bleibt nach einem Abbruch ein
Fenster liegen und ist sicher kein Deploy mehr aktiv: Datei loeschen.

**Pro Arbeitskopie laeuft nur ein Deploy.** `preview`, `live` und die volle
`validate` nehmen eine Sperre (`.workflow/lock.json`), QA ebenfalls; der
Kindprozess des Workflows erkennt die eigene und laeuft durch. Ein zweiter Lauf
bricht mit `WORKTREE_BUSY` ab und nennt, wer blockiert. Grund: am 2026-09-26
arbeiteten zwei Sitzungen gleichzeitig im selben Worktree — die
Theme-Check-Baseline wurde zwischen Schreiben und Lesen ueberschrieben, HEAD
sprang mitten im Lauf weg, und das freigegebene Preview-Theme wurde von der
anderen Sitzung publiziert. Eine verwaiste Sperre uebernimmt der naechste Lauf
selbst; sofort geht es mit Loeschen der Datei. `doctor` und
`validate --static` sind absichtlich frei und geben auch waehrend eines Deploys
Auskunft.

`--p0`/`--p1` sind die Zahl offener P0/P1-Befunde und haben bewusst keinen Standardwert – ohne sie bricht Preview wie Live mit `FINDINGS_BLOCK` ab. Wird zwischen Preview und Live ein fremder PR nach `main` gemergt, bricht Live mit `LIVE_SOURCE` ab: `main` nachziehen, Preview neu, dann Live.

Bricht ein Gate ab, ist das ein echter Befund — Ursache beheben, niemals das
Gate ausbauen. Ein abgelehnter Push mit „fetch first" heisst: jemand hat
parallel nach `main` gepusht — `git pull --rebase origin main`, dann erneut pushen.

### Deploy ueber die KI-Bruecke (seit 2026-12-14)

Fuer Sitzungen ohne Prozessrechte (Codex in der Sandbox) und fuer Deploys ohne offenes
Terminal fuehrt der Mac-Dienst `ki:bruecke` die Kette aus (`scripts/deploy-bruecke.mjs`).
Er committet, pusht und mergt nie, nimmt nur bereits nach `main` gemergte Staende und
laeuft im einen Deploy-Worktree auf `main`:

```
npm run -s ki:bruecke -- senden deploy <SHA von origin/main> "<woertliche Freigabe des Inhabers>" [--nur pruefen|preview|live]
npm run -s ki:bruecke -- ergebnis <job> [--bis 900]      # Preview + Live dauern zusammen etwa 20 bis 40 Minuten
```

- **Freigabe:** `freigabe` ist die woertliche Freigabe des Inhabers fuer diesen Stand (10 bis 300 Zeichen,
  eine Zeile). Ohne sie, mit anderer SHA als `origin/main` oder bei belegtem Deploy-Fenster lehnt der Dienst ab.
  Kritische Aenderungen (Liste unter „Chat-Waechter“ in `AGENTS.md`) nur mit dem Ja des Inhabers.
- **Reihenfolge:** Stand pruefen (HEAD = origin/main = SHA) → `deploy:frei` → `workflow:doctor` (nur die
  Preview-Evidence darf offen sein) → `workflow:preview` → `workflow:live` → oeffentlicher Shop ohne
  Preview-Parameter (HTTP 200, `Shopify.theme` ist das neue Theme mit Rolle `main`). Jedes Gate gilt
  unveraendert; ein Abbruch ist das Ergebnis (`fehler`, `belegt`, `abgelehnt`), der Dienst versucht nichts anderes.
- **`--nur pruefen`** laeuft alles bis vor die Preview und rollt nichts aus; **`--nur preview`** stoppt vor Live (das
  Deploy-Fenster bleibt dann bis Live offen, hoechstens 60 Minuten); **`--nur live`** setzt danach fort (ohne
  neue Preview; der Workflow verlangt die Preview-Evidence fuer genau diesen Commit). Ein leeres oder unbekanntes
  `--nur` wird abgelehnt, nie zum vollen Deploy.
- **Reihenfolge der Pruefungen:** erst `fetch`, SHA gegen `origin/main` und `deploy:frei` - erst dann wird der
  Deploy-Worktree vorgespult. Eine abgelehnte Freigabe laesst ihn unberuehrt. Meldet Live einen Fehler, schaut der
  Dienst im Shop nach, ob das neue Theme trotzdem schon MAIN ist, und nennt die Buchung.
- **Eine Buchung bleibt beim Auftraggeber:** nach Live tauschen `live` und `preview` in
  `domains/shopify/live-theme.json` (Namen und `verifiedAt` aus der Admin API), `npm run theme:guard`, PR. Die
  Antwort nennt die neuen IDs.
- Ein Deploy zur Zeit (Sperrdatei und Workflow-Sperre). Wird der Dienst oder der Mac waehrenddessen beendet,
  meldet der naechste Durchlauf `unterbrochen`; dann `deploy:frei` und `workflow:doctor` ansehen, ein offenes
  Fenster loescht sich nach 60 Minuten. Den Dienst (`--neu`) nie mitten in einem Deploy neu laden.

### In Remote-Sessions (claude.ai/code)

| | Status |
|---|---|
| GitHub, git push | geht |
| Shopify Admin API (Shopify MCP) | geht — liest Theme-Dateien und Produktdaten, schreibt in unpublished Themes |
| Storefront `teppich-paradies.net` / `*.myshopify.com` | **403 an der Egress-Policy** — keine Screenshots |
| Shopify CLI (`theme push/pull/list`) | kein Token + Domains blockiert |

Struktur und Syntax sind hier pruefbar, **das Aussehen nicht**. Browser-Schritte
(COMPARE, SEO, FULL_QA, SALES) schlagen fehl — deshalb `--static`. Deploys laufen lokal.

## Werkzeug-Details

**`theme:diff`** braucht ein Manifest aus der Admin API (`checksumMd5` = MD5 der
Rohbytes, rund 500 Dateien = zwei Seiten, bei `hasNextPage` mit `after` blaettern).
Ergebnis als `{themeId, themeName, files:[{filename, checksumMd5}]}` ablegen:

```graphql
query { theme(id: "gid://shopify/OnlineStoreTheme/<id>") {
  name files(first: 250) { pageInfo { hasNextPage endCursor }
  nodes { filename checksumMd5 } } } }
```

**`workflow:scratch`** laeuft aus jedem Branch, auch mit uncommitteten
Aenderungen, schreibt keine Evidence und verweigert das Live-Theme und das
Preview-Evidence-Theme. Zum Deployen bleibt es bei `preview` → `live`.
