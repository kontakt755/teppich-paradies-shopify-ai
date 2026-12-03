# Deployment-Fehlerdatenbank

Erfahrungen aus echten Deploy-Sitzungen, die das CLI selbst nicht ausgeben kann.

**Die Lösung je Fehlercode steht nicht mehr hier, sondern im Code:** `GATE_REMEDIATION` in `workflow/core.mjs`. Jeder Gate-Fehlschlag druckt seither seine eigene Remediation direkt im Terminal, und ein Test erzwingt, dass jeder geworfene Code dort einen Eintrag hat. Diese Datei darf das bewusst **nicht** duplizieren – eine zweite Liste würde vom Code wegdriften und dann falsche Fixes vorschlagen.

Hier steht nur, was aus einem einzelnen Fehlercode nicht hervorgeht: Reihenfolge, Umgebungsgrenzen, Vorfälle.

Lesereihenfolge laut `.ai/README.md`: erst `AGENTS.md`, dann bei Deploy-Aufgaben diese Datei.

## Vor jedem Deploy-Versuch prüfen

1. `git status` – kein offener Merge, keine uncommitted changes.
2. `git fetch origin main && git log HEAD..origin/main --oneline` – lokal identisch mit `origin/main`? Falls nicht: `git pull --ff-only origin main` (nur auf `main`; `git reset --hard` sperrt der Guard-Hook. Scheitert das Vorspulen, ist lokales `main` abgewichen - das ist ein Befund, nicht ueberschreiben).
3. `.ai/../domains/shopify/live-theme.json` lesen – das ist die einzige Quelle für Theme-IDs, nicht raten oder aus Prosa/altem Chat übernehmen.
4. Erst `workflow:preview`, dann erst `workflow:live` – Live verlangt existierende Preview-Evidence für exakt den aktuellen `origin/main`-Commit.

## Was das CLI nicht selbst sagen kann

### `shopify theme push` hängt / fragt "Push theme files to the live theme...?"
Shopify CLI verlangt eine interaktive Bestätigung. Piping (`echo "y" | ...`) und `--force` lösen das **nicht** – die CLI erkennt den Non-TTY-Kontext und bricht bewusst ab. Es gibt keinen non-interaktiven Workaround: Der Mensch muss den Befehl im eigenen Terminal ausführen. Immer mit `--only <datei>` scopen, nie ungezielt das ganze Theme pushen.

### PREVIEW_DIFF durch Dateien, die in main geloescht wurden

Der Preview-Push laeuft mit `--nodelete` (`previewPushArgs` in `workflow/core.mjs`). Was in main
geloescht wurde, bleibt deshalb auf dem Preview-Theme liegen, und `PREVIEW_DIFF` blockiert jeden
weiteren Lauf — dauerhaft, denn kein Lauf entfernt die Datei je von selbst. Am 2026-09-12 lief das
zwei Sitzungen am selben Tag: einmal `sections/tp-zwei-wege.liquid` (der Inhalt war nach `snippets/`
umgezogen), einmal `snippets/tp-drawer-bildraster.liquid` plus sieben JSON-Dateien ohne den
Shopify-Kommentarkopf.

Erkennen — Theme ziehen und beide Richtungen vergleichen:

```
shopify theme pull --store <store> --theme <preview-id> --path /tmp/prev
for d in assets blocks config layout locales sections snippets templates; do diff -rq /tmp/prev/$d $d; done
```

`Only in /tmp/prev/...` ist die ueberzaehlige Datei auf dem Theme, `Only in <repo>/...` waere eine
fehlende. `config/settings_data.json` ist vom Vergleich ausgenommen und darf abweichen.

Beheben: die Datei im Shopify-Admin unter Code bearbeiten aus dem Theme loeschen. `themeFilesDelete`
ueber den MCP ist gesperrt ("Theme deletion is blocked"), und ein Push ohne `--nodelete` ist der
falsche Weg: Am 2026-09-12 zielte er auf ein Theme, das zwischenzeitlich MAIN geworden war — nur die
CLI-Sperre gegen Pushes auf das Live-Theme hat das aufgehalten. Deshalb vor jedem Handgriff am Theme
die Rollen frisch abfragen und sich nicht auf den Stand aus der eigenen Sitzung verlassen; bei
mehreren parallelen Sitzungen wechselt das Live-Theme im Minutentakt.

**Nachtrag 2026-09-21 - gezielt per CLI statt im Admin, und immer zweimal.** Der Fall trat wieder auf
(#421 loeschte drei Kartenbloecke, der Livegang hing; #430 holte die Dateien voruebergehend nach main
zurueck). Zwei Dinge sind seither belegt:

1. Auf einem **UNPUBLISHED** Theme geht das Entfernen auch ohne Admin-Klick: aus einem Checkout, in dem
   die Dateien fehlen, ein Push, der mit `--only` auf **genau diese Pfade** begrenzt ist:
   `shopify theme push --store <store> --theme <id> --path . --only <pfad1> --only <pfad2>`.
   Der Filter gilt fuer beide Seiten, entfernt wird nur, was er trifft (am Wegwerf-Theme erprobt, dann am
   Preview-Theme; Gegenprobe ueber `theme(id).files(filenames: [...])`). Rolle **unmittelbar davor** frisch
   pruefen, nie waehrend ein anderer Lauf ins selbe Theme schreibt, nie ohne `--only`. Auf MAIN sperrt die
   CLI den Push - das ist gewollt und bleibt so.
2. Die Dateien liegen auf **beiden** Wechsel-Themes. Nach dem Entfernen aus dem Preview-Theme liegen sie
   weiter auf MAIN; beim naechsten Livegang tauschen die Rollen, und der **uebernaechste** Preview-Lauf
   ist wieder rot. Der Handgriff gehoert deshalb zweimal in den Plan: einmal sofort, einmal nach dem
   naechsten Rollentausch auf dem dann unveroeffentlichten Alt-Theme (Beispiel: Issue #435).

Reihenfolge, wenn ein PR Theme-Dateien loescht: **vor** dem Merge ansagen; Merge und Entfernen aus dem
Preview-Theme direkt hintereinander, ohne Preview-Lauf dazwischen - sonst entsteht die Drift in der einen
oder der anderen Richtung.

### SEO-Fehlschlag ist oft nicht der eigene Diff
Am 2026-09-03 blockierte der SEO-Gate einen Live-Deploy mit 16 Fehlern, die alle vorbestanden: Die Google-Rating-API lieferte 404 auf allen PDPs (Desktop + Mobile), völlig unabhängig von der Änderung. `npm run seo:check` laufen lassen, `SEO_REPORT.md` öffnen und die ERROR-Sektion gegen den eigenen Diff halten, bevor Zeit in die falsche Ursache fließt. Ein Override existiert bewusst nicht (`--force-seo-override` wurde ausprobiert, gibt es nicht) – Altfehler müssen behoben werden, und ob trotzdem deployt wird, entscheidet der Mensch, nicht der Agent.

### COMPARE rot nur auf dem Preview-Theme: `showPopover … disconnected popover`
Am 2026-10-07 brach `workflow:preview` zweimal bei COMPARE ab, der Compare-Check allein gegen Live war gruen. Fehler im Bericht `qa/results/compare-readiness.json`: `Failed to execute 'showPopover' on 'HTMLElement': Invalid on disconnected popover elements.` Das einzige Popover auf der Testseite war `#PBarNextFrameWrapper`, Shopifys Vorschauleiste - die gibt es nur auf Preview-Themes. Der QA-Helfer entfernte sie aus dem DOM, Shopifys Skript rief danach noch `showPopover()` darauf auf. Seit #925 wird sie nur per CSS versteckt. Erkennen: denselben Check mit `WORKFLOW_BASE_URL=https://www.teppich-paradies.net/?preview_theme_id=<id>` und ohne mehrfach laufen lassen und die Quote vergleichen (vorher 3 von 4 gegen 0 von 4) - und auf der Preview-Seite per `document.querySelectorAll('[popover]')` nachsehen, wem das Popover gehoert, bevor man im Theme sucht.

### PREVIEW_HTTP 500 direkt nach dem Push (Kaltstart)
Am 2026-10-12 brach `workflow:preview` zweimal hintereinander (Deploys von #1146 und #1150) nach erfolgreichem Push mit `PREVIEW_HTTP: Preview-URL antwortet mit HTTP 500` ab. Eine Minute spaeter lieferten Startseite und Produktseiten mit `?preview_theme_id=` HTTP 200, und ein unveraenderter zweiter Lauf von Preview und Live ging durch. Ursache: Shopify rendert das frisch hochgeladene Theme beim ersten Aufruf kalt. Seither prueft `assertPreviewHttp` (`workflow/core.mjs`) ein 5xx nach 20 s und nach weiteren 40 s erneut (`PREVIEW_HTTP_WAITS_MS` in `workflow/retry.mjs`); die Anzahl der Versuche steht als `previewHttpAttempts` in `.workflow/preview.json`. 4xx bricht weiterhin sofort ab, und ein 5xx, das nach drei Versuchen bleibt, ist kein Kaltstart mehr: dann die Preview-URL im Browser oeffnen und den Renderfehler suchen, statt den Lauf blind zu wiederholen. Die Wartezeiten nicht weiter verlaengern, um ein rotes Gate gruen zu bekommen.

### Zwei Sitzungen im selben main-Worktree
Codex (ChatGPT-App) und Claude deployen aus demselben Worktree auf `main`. Vor `git pull` oder einem eigenen Lauf `.workflow/lock.json` und `ps -eo pid,etime,command | grep workflow/cli` pruefen; laeuft etwas, nichts anfassen. Wird waehrend eines fremden Preview-Laufs ein PR nach `main` gemergt, passt dessen Evidence nicht mehr und Live bricht mit `LIVE_SOURCE` ab - dann Preview auf dem neuen Stand wiederholen. Die von `validate` geaenderte `qa/evidence/local-verification.json` macht den Tree fuer den naechsten Lauf schmutzig: benannt wegstashen (`git stash push -m <tag> -- <datei>`), nicht verwerfen.

### Merge-in-Progress beim Session-Start
Eine vorherige Sitzung kann einen offenen Merge hinterlassen. `git status` gehört als allererster Schritt in jede Deploy-Sitzung. Bei offenem Merge ohne Konflikte erst mit dem Menschen klären, ob `git merge --abort` sicher ist.

### Grosshandel-Sync ohne Token — nutze MCP statt Node
Der alte Weg (Node-Script mit Token in .env.local) funktioniert nicht:
- Token-Suche in Shopify Admin ist zeitfressend (wurde zigmal probiert)
- Node-Script kann MCP nicht nutzen (Architektur-Grenze)
- .env.local speichern ist nicht wartbar

**Lösung seit 2026-09-04: Pure-Claude-Sync via MCP**
```bash
npm run sync:grosshandel
```

Das startet einen Orchestrator, der mich (Claude) auffordert:
1. Die Shopify GraphQL Admin API über den Shopify-MCP zu nutzen
2. Alle bestehenden Produkte abzufragen
3. Neue Artikel zu erstellen (Draft-Status)
4. Existierende Artikel zu aktualisieren
5. Einen Report zu generieren

**Warum das funktioniert:**
- Der MCP-Server ist bereits authentifiziert
- Ich (Claude) habe Zugriff auf Shopify-MCP-Tools
- Kein Token nötig, kein .env.local, keine Suche

**Alternativen (nicht empfohlen):**
- GitHub Actions `npm run sync:grosshandel` (läuft tägl. 2 AM, braucht Secret)
- Node mit Token in .env.local (zeitraubend zu finden, nicht wartbar)

Die Pure-Claude-Lösung ist endgültig und wartbar.

### Shopify-Schreibzugriff: kein Token suchen, kein Chrome bemuehen
Zwei Sitzungen am 2026-09-04 gingen dafuer drauf, einen `shpat_`-Token zu
beschaffen und Variantenpreise ueber Chrome-Automation zu setzen. Beides war
unnoetig — der Shopify-MCP-Server ist bereits authentifiziert und konnte die
Schreibzugriffe die ganze Zeit. Die geltende Regel steht in `CLAUDE.md` unter
„Shopify-Schreibzugriff"; sie wird hier bewusst **nicht** wiederholt.

Merkmal, an dem man die Sackgasse frueh erkennt: ein Token mit Praefix `atkn_`
(App-Automatisierung) an der GraphQL Admin API liefert „Invalid API key or
access token". Wer daraufhin nach dem „richtigen" Token sucht, loest das
falsche Problem — der MCP-Server braucht gar keinen.

### Theme-IDs altern schneller als Notizen
Eine Theme-ID aus einem älteren Chat, Report oder Commit kann inzwischen eine andere Rolle haben. `domains/shopify/live-theme.json` ist die einzige Quelle; bei Zweifel die Rollen direkt per Admin-API prüfen (`themes(first: 20) { nodes { id name role } }`) und die Datei angleichen.

### `npm run -s kurz -- push` bricht mit "is not valid JSON" ab

Symptom: `SyntaxError: Unexpected token '<', "<claude-co"...` oder `Unexpected token 'U', "Uploading "...` aus `scripts/kurz.mjs`.
Ursache: `shopify theme push --json` schreibt neben der JSON-Zeile weitere Zeilen auf stdout/stderr
(Plugin-Hinweis `<claude-code-hint ...>`, Fortschritt `Uploading files ...`). Der Filter erwartet reines JSON.
Fix: Ausgabe in eine Datei leiten und nur die JSON-Zeile weiterreichen:

```bash
shopify theme push --theme <id> --only <datei> --nodelete --json > /tmp/push.out 2>&1
grep -E '^\{' /tmp/push.out | npm run -s kurz -- push || tail -8 /tmp/push.out
```

Mehrere `--only` in der zsh nie aus einer String-Variable expandieren (wird ein Argument, "Nonexistent flag"), sondern als Array: `args=(); while read f; do args+=(--only "$f"); done < liste.txt`.

## Funktionierender Ablauf (Stand 2026-09-04)

```bash
# 1. Sauberer Start
git status
git fetch origin main
git pull --ff-only origin main   # NUR auf main; reset --hard sperrt der Guard-Hook

# 2. Aktuelle Theme-IDs holen
cat domains/shopify/live-theme.json

# 3. Preview zuerst, mit explizitem P0/P1
npm run workflow:preview -- --theme-id <PREVIEW_ID> --p0 0 --p1 0 --approve-preview

# 4. Visuell prüfen (Browser/Screenshots) bevor Live versucht wird

# 5. Live erst danach, mit allen nötigen Flags
npm run workflow:live -- --theme-id <LIVE_ID> --p0 0 --p1 0 --approve-live --approval-text "PUBLISH LIVE" --execute
```

Schlägt ein Gate fehl, druckt das CLI seit 2026-09-04 unter der Fehlermeldung direkt `Fix:` und, wo sinnvoll, `Befehl:`. Diesen Hinweis lesen und befolgen, statt Flags zu raten oder Overrides zu suchen.

## Vorfall 2026-09-03: warum es diese Datei gibt

Ein Deploy einer zweizeiligen Änderung an `config/settings_data.json` brauchte rund zwei Stunden. Nicht wegen der Änderung, sondern weil sechs Gates **nacheinander** fehlschlugen und jeder Fehler erst sichtbar wurde, nachdem der vorige behoben war: `PREVIEW_SOURCE` → SEO → `THEME_ID_AMBIGUOUS` → `FINDINGS_BLOCK` → `PREVIEW_EVIDENCE` → `PREVIEW_ROLE`. Keine dieser Meldungen nannte damals eine Lösung.

Die Konsequenz daraus war nicht mehr Dokumentation, sondern die Remediation direkt im Code (`GATE_REMEDIATION`). Der Sammel-Preflight `npm run workflow:doctor` existiert seit 2026-09-04 und schliesst die Luecke: Er prüft alle Voraussetzungen in **einem** Durchlauf und meldet jeden offenen Punkt samt Fix, statt sechsmal nacheinander an je einem Gate zu scheitern.

**Vor jedem Deploy zuerst `npm run workflow:doctor` laufen lassen.** Vor der Preview darf genau ein Punkt offen sein: `Preview-Evidence passt zum aktuellen origin/main` – diese Evidence entsteht erst durch `workflow:preview`, der Doctor meldet deshalb vor jeder neuen Preview `PREFLIGHT: 1 offen`. Alle anderen Punkte muessen `OK` sein. `PREFLIGHT: BEREIT` (alles gruen) ist die Bedingung fuer `workflow:live`.

## SEO rot auf der Preview: „Section sections--…__header_section not found in the section rendering response“ (2026-11-07)

Nur auf dem Preview-Theme, meist Mobile: Horizon laedt den Kopf per Section Rendering nach, Shopify verwirft dabei die Vorschau (302 ohne `preview_theme_id`) und rendert das Live-Theme, das die Kopfgruppe des Preview-Themes nicht kennt. Seit 2026-11-07 stufen SEO-Check und QA diesen einen Fehler **nur auf Preview-Themes** als Warnung `PREVIEW_ARTEFAKT` ein (`qa/console-classification.mjs`), und nur wenn der Kopf-Abruf im selben Seitenaufruf nachweislich mit 404 kam; ohne diesen Beleg und gegen Live bleibt er ein Fehler. Gegenprobe: `curl -s -o /dev/null -w '%{http_code}' 'https://www.teppich-paradies.net/?section_id=<Live-Kopf-ID>'` muss 200 liefern. Laufen gleichzeitig andere Storefront-Pruefungen (z. B. `menu:guard`), kommen 429 dazu - waehrend einer Preview keine weiteren Storefront-Laeufe starten.
