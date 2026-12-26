# Livegang Bodenlexikon, Problem-Finder und Bedarfsrechner

Stand 2026-12-22. Was im Shop schon steht, was fehlt und in welcher Reihenfolge
es live geht. Werkzeug: `npm run -s bodenwissen:anlegen`
(`scripts/bodenwissen-anlegen.mjs`, Trockenlauf ist Standard).

## 1. Stand im Shop (Admin-API gelesen am 2026-12-22)

| Baustein | Stand |
|---|---|
| Metaobjekt-Definitionen `tp_lexikon`, `tp_bodenproblem` | vorhanden, Storefront lesbar, Felder wie `CONTENT_MODEL.md` Abschnitt 6 |
| Lexikon-Eintraege | 16 von 16 freigegebenen im Shop (angelegt 2026-10-13); bei `trittschall` fehlt das Feld `artikel` (Artikel kam am 2026-12-04) |
| Problem-Eintraege | 6 von 6 freigegebenen im Shop, Inhalt wie im Repository |
| Seiten `/pages/bodenlexikon`, `/pages/bodenprobleme`, `/pages/boden-rechner` | **fehlen alle drei** |
| Weiterleitung `/pages/bodenlexikon` -> `/pages/ratgeber` (301) | besteht; faellt mit dem Veroeffentlichen der Seite weg |
| Ziele in `templates/page.ratgeber-start.json` | leer: `lexikon_seite`, `probleme_seite` (Suche) und `ziel` der drei Werkzeug-Karten - deshalb zeigt die Ratgeber-Uebersicht keine Werkzeuge |

Nicht live-reif und vom Skript gesperrt: `dehnungsfuge`, `nutzschicht`
(Status `fachpruefung`, warten auf das Verlegeteam) und 15 Probleme mit Status
`idee` (kein Ziel-Artikel, Ursachen sind Platzhalter).

## 2. Was der Inhaber vorher freigibt (sichtbare Texte)

1. **Seitentitel** = H1 und Titel im Suchergebnis: „Bodenlexikon", „Problem-Finder",
   „Bedarf berechnen" (Vorschlag aus den Werkzeug-Karten; aendern in `SEITEN` im Skript).
2. **Wortlaut der 16 Lexikon-Eintraege und 6 Probleme** auf eigenen Seiten. Die
   Lexikon-Kurztexte stehen laut Theme schon als Aufklappzeile in der Tabelle der
   technischen Daten; neu ist die eigene Seite.
3. **Texte der drei Werkzeug-Karten** auf `/pages/ratgeber` (stehen schon im Template).
   Die Karte Problem-Finder nennt „Druckstellen" - dazu gibt es noch keinen sichtbaren
   Eintrag; Wort streichen oder den Eintrag erst fertigstellen.

Fachlich offen, aber kein Hindernis (Texte bleiben bewusst allgemein): die
`expert_input`-Fragen in `LEXIKON.md`, Abschnitt „Offene Fachauskuenfte".

## 3. Reihenfolge

1. **Trockenlauf:** `npm run -s bodenwissen:anlegen -- --veroeffentlichen`. Erwartet am
   Stand oben: 1 Eintrag angleichen, 3 Seiten anlegen, 1 Weiterleitung loeschen. Bricht
   das Lesen ueber die Shopify CLI ab (Anmeldung oder Scope), steht der Ausweg im
   Kopfkommentar des Skripts (`--ist`, Schreiben ueber den Admin-MCP).
2. **Verborgen anlegen (ohne Aussenwirkung):** `npm run -s bodenwissen:anlegen -- --schreiben`.
   Seiten entstehen unveroeffentlicht, die 301 bleibt. Danach Vorschau im Arbeitstheme
   ansehen (Handy 390 px und Desktop): Gruppen, Anker, Artikel-Links, Filter im
   Problem-Finder, Rechner. Erster Render-Test mit echten Daten, siehe `LEXIKON.md`,
   „Technischer Vorbehalt".
3. **Freigabe des Inhabers** fuer Abschnitt 2.
4. **Livegang:** `npm run -s bodenwissen:anlegen -- --schreiben --veroeffentlichen`.
   Seiten werden sichtbar, die 301 faellt weg, die Gegenprobe muss „Plan leer" melden
   (sonst Exit 1). Ab hier zeigt die Produktseite den Link „Im Bodenlexikon nachlesen".
5. **Theme-PR:** in `templates/page.ratgeber-start.json` die fuenf Ziele setzen
   (`shopify://pages/bodenlexikon`, `shopify://pages/bodenprobleme`,
   `shopify://pages/boden-rechner`), nach Skill `theme-regeln` und `deploy`. Erst nach
   Schritt 4 - vorher fuehrten die Karten auf eine 404.
6. **Live pruefen** ohne Vorschau-Parameter: die drei Seiten (200, H1, Eintraege),
   `/pages/ratgeber` (drei Werkzeug-Karten, Suche findet einen Begriff), eine Produktseite
   mit Tabelle. `README.md` (Tabelle „Stand") nachziehen.

Rueckweg: `rollback.json` im Ausgabeordner (Gegenmutation je Schritt, von oben nach unten
ausfuehren) - Seiten verbergen, 301 neu anlegen; das Theme per Revert des Theme-PR.

## 4. Danach

- Seit dem Bau des Problem-Finders sind Ratgeber zu Vinyl, Laminat und Untergrund
  entstanden. Von den 15 Problemen mit Status `idee` lassen sich die zu Vinyl und PVC jetzt
  gegen echte Artikel pruefen (Regel und Belegpflicht: `PROBLEM_FINDER.md`, Abschnitt 3 und 5).
  Zeigt ein Problem auf einen Artikel ausserhalb von `ratgeber-teppichboden`, braucht die
  Section `tp-bodenprobleme` die Einstellung `blogs`.
- `dehnungsfuge` und `nutzschicht` nach der Fachpruefung auf `freigegeben` setzen und
  `npm run -s bodenwissen:anlegen -- --schreiben` erneut laufen lassen (legt nur sie an).
