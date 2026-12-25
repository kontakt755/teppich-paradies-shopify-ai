# SEO- und KI-Technik, 24.12.2026 (nur lesend)

- **Stand:** `ceb4e090f`, geprüft am 23.12.2026 abends.
- **Modus:** Quelltext, Produktdaten vom 23.12. (3.140 aktive Produkte), Admin-API nur lesend.
- **Live:** 18 von 20 erlaubten Aufrufen, mindestens 5 s Abstand, rohes HTML ohne JavaScript. Einer davon lief ins Leere, einer nutzte einen falschen Filterwert (nur das Canonical daraus zählt).
- **Nichts geändert.** Für KI-Suche prüft dieser Bericht die Abrufbarkeit. Er verspricht keine Zitate und keine Plätze.

## Guards

| Guard | Ergebnis |
|---|---|
| liquid | 645 Dateien, 0 Fehler |
| schema | 295 Schemata, 0 Fehler |
| template | 38 Templates, 0 Fehler, 7 Warnungen (u. a. Kopfbereich bei 50 von 50 Blöcken) |
| theme | 0 Fehler |
| schrift | 666 Dateien, 0 Fehler |
| themecheck | **kein Ergebnis:** Prozess zweimal mit SIGABRT abgebrochen, Ursache nicht untersucht |
| `seo:check` | nicht gestartet (zu viele Live-Aufrufe) |

## Befunde nach Wirkung gegen Aufwand

### Hoch

**S1 · Brotkrume bei Parkett und Laminat verdreht (280 Produkte)**
- Ort: `snippets/product-information-content.liquid:127-128` (längster Kollektionstitel gewinnt) und `:149-150`.
- Beleg: live auf einem Parkett-Produkt „Start > Parkett > Laminat & Parkett > Produkt“. Nachgerechnet für alle aktiven Produkte: 213 Parkett, 67 Laminat.
- Wirkung: Sichtbarer Pfad und BreadcrumbList nennen die Sammelseite als Unterkategorie von Parkett.
- Dazu fehlt bei 186 Produkten „Vinyl von der Rolle“ die Elternstufe „Vinylboden“, bei rund 200 Zubehörprodukten die Stufe „Zubehör“.
- Vorschlag: Sammelkollektion `laminat-parkett` in beiden Schleifen überspringen, wie es dort schon für `angebote-` und `black-week` geschieht. Die fehlenden Elternstufen als feste Zuordnung ergänzen, wie bei „Teppich nach Maß“ (`:187`).
- Aufwand: klein.

**S2 · Kategorien ohne Blätterlinks: 1.386 von 3.140 Produkten stehen nur hinter dem Nachladen**
- Ort: `snippets/product-grid.liquid:237-241`. Bei Endlos-Laden steht dort nur ein leeres `<span>`, Links gibt es nur im anderen Zweig. Das Nachladen macht `assets/paginated-list.js:112-152`.
- Beleg: 95 von 104 Kategorien laden endlos, 60 davon haben mehr als 24 Produkte. `/collections/vinylboden-eiche` (710 Produkte) hat im HTML 24 Produktlinks und keinen `<a>`-Link auf Seite 2. `/collections/parkett` blättert richtig (Links auf 2, 3 und 14).
- Zählung: Produkte, die auf keiner ersten Seite und in keiner geblätterten Kategorie stehen: 456 Klebevinyl, 448 Klickvinyl, 187 Teppich nach Maß, 115 Teppichboden, 115 Vinyl von der Rolle, 65 übrige. Die gerechnete erste Seite stimmt bei drei Live-Proben vollständig.
- Einordnung: Die Produkte sind **nicht unauffindbar**. Sie stehen in der Sitemap, im Kopf steht `<link rel="next">`, und Seite 2 funktioniert mit eigenem Canonical. Einzelne sind auch von anderen Produktseiten verlinkt (nicht gezählt). Es fehlt der normale interne Link.
- Quelle: Google folgt laut eigener Anleitung Adressen in `href` und klickt in der Regel keine Knöpfe ([Pagination](https://developers.google.com/search/docs/specialty/ecommerce/pagination-and-incremental-page-loading); hier nur als Suchauszug gelesen).
- Vorschlag: Unter dem Raster einen echten Link „Weitere Produkte“ auf `paginate.next.url` ausgeben. Das Nachladen bleibt.
- Aufwand: klein bis mittel. **Messfenster Kategorie: erst ab 30.12.**

**S3 · Links führen auf Filteradressen statt auf die eigenen Zielseiten**
- Ort: Hauptmenü (Shopify) und Kategorienavigation; im Footer `blocks/tp-footer-links.liquid:100`.
- Beleg: Filteradressen haben das Canonical der Hauptkategorie (live geprüft). Der Link stärkt also nicht die Zielseite.

| Linktext | führt heute auf | vorhandene Zielseite |
|---|---|---|
| Alle Holzdekore (Navigation Vinylboden) | Filter | `vinylboden-holzoptik` (920 Produkte) |
| Alle Steindekore (Navigation Vinylboden) | Filter | `vinylboden-fliesenoptik` (296) |
| Teppichboden: Wohn-, Schlaf-, Kinderzimmer (Menü) | Filter | `teppichboden-wohnzimmer`, `-schlafzimmer`, `-kinderzimmer` (je 200 bis 213) |
| Teppich nach Maß: Wolle (Menü) | Filter | `wollteppich-nach-mass` (70) |

- Die fünf Vinylseiten vom 23.12. sind schwach verlinkt: `vinylboden-beige` aus einem Kategorietext, `vinylboden-eiche`, `vinylboden-betonoptik`, `pvc-boden-holzoptik` und `klickvinyl-fliesenoptik` aus je zwei. Kein Ratgeber verlinkt sie.
- Der Footer nennt Schlaf- und Kinderzimmer, aber nicht das Wohnzimmer.
- Vorschlag: Ziele tauschen, Texte lassen. Vorher vergleichen, ob Filter und Zielseite dieselben Produkte zeigen. Das Wohnzimmer im Footer ergänzen.
- Grenze: Für das Menü „Teppiche“ gilt die Entscheidung vom 23.12. „Links und Filter bleiben gleich“. „Wolle“ daher nur mit neuer Zustimmung.
- Aufwand: klein. **Ab 30.12.**

### Mittel

**S4 · Fünf Serviceseiten zeichnen dieselbe Leistung aus**
- Ort: `sections/tp-verlegegebiet.liquid:379-381`: fester Name „Liefer- und Verlegeservice für Teppichboden und Vinyl von der Rolle“ und feste Adresse `/pages/liefer-verlegeservice`.
- Beleg: eingebunden in fünf Vorlagen (`page.verlegeservice`, `page.treppenverlegung`, `page.teppichboden-verlegen`, `page.vinylboden-verlegen`, `page.verlegung-berlin-nord`). Live auf `/pages/treppenverlegung` bestätigt.
- Wirkung: Treppe, Vinyl und Berlin sind im Markup keine eigene Leistung.
- Vorschlag: Name und `serviceType` je Seite, Adresse aus `canonical_url`. Muster im eigenen Code: `sections/tp-maler-service.liquid:80-90`.
- Aufwand: klein. Verlegeseiten nach heutiger Planung erst ab 07.01. anfassen.

**S5 · Produktseiten verlinken keinen Ratgeber**
- Beleg: vier von vier geprüften Produktseiten (Rolle, Parkett, Klickvinyl, Teppich nach Maß) haben im Hauptinhalt 0 Ratgeberlinks. Auch die Seite Treppenverlegung verlinkt den Treppen-Ratgeber nicht.
- Umgekehrt fehlt Artikeln der Zulauf. Ohne Link aus Kategorie- oder Ratgebertext: `kunstrasen-verlegen-und-pflegen`, `teppich-kuerzen-und-zuschneiden`, `teppichgroesse-richtig-waehlen`, `welcher-bodenbelag-passt-zu-mir`. Sie sind über die Ratgeber-Übersicht erreichbar.
- Vorschlag: je Produktart ein bis zwei feste Links auf vorhandene Artikel, keine neuen Texte.
- Aufwand: klein bis mittel.

**S6 · Zwei verwaiste Kategorien in der Sitemap**
- `winterdeals-2026` (158 Produkte, 20 Wörter Text) überschneidet sich mit „Teppiche nach Maß“. `stark-reduziert` hat 3 Produkte. Auf beide zeigt kein gefundener Link.
- Vorschlag: nach Ende der Aktion nicht mehr veröffentlichen und per 301 umleiten, `stark-reduziert` auf die Angebote. Vorher prüfen, ob Anzeigen oder Mails darauf zeigen.
- Aufwand: klein, Entscheidung des Inhabers.

**S7 · Beschreibungen sind nicht doppelt, aber nach Schablone**
- Beleg: 0 doppelte Titel, 0 doppelte Beschreibungen. Ohne Name, Farbe und Zahlen fallen aber 2.807 von 3.140 Beschreibungen in 188 gleiche Muster (Klickvinyl 523 von 524, Klebevinyl 506 von 506).
- Produkttexte: 262 Produkte in 48 Gruppen sind wortgleich. 156 von 213 Parkettprodukten haben unter 50 Wörter.
- Vorschlag: **keine Massentexte.** Das Muster je Produktart einmal um vorhandene Fakten ergänzen (Nutzschicht, Paketinhalt, Muster ja oder nein). Preise weglassen, sie veralten.
- Aufwand: mittel, Massendaten, Freigabe nötig.

**S8 · Befristete Lieferhinweise veralten**
- Beleg: „vor Weihnachten nicht zugesagt“ an 61 Maßteppichen, „erst ab Januar 2027“ an 92 Produkten. Die Texte stehen im HTML und werden von Suchmaschinen und KI mitgelesen.
- Vorschlag: den ersten Hinweis nach den Feiertagen entfernen, den zweiten im Januar je Lieferant prüfen.
- Aufwand: klein.

### Niedrig

- **S9 · Brotkrume neuer Kategorien ohne Elternstufe:** `snippets/tp-breadcrumb.liquid:49-108` kennt nur das Hauptmenü. Die Seite Eiche zeigt „Start > Vinylboden in Eiche“. Vorschlag: kleine feste Elternliste. Ab 30.12.
- **S10 · Streichpreis fehlt im Markup von Rollen- und Paketware:** `snippets/tp-product-structured-data.liquid:522-540`; das Maßbeispiel (`:513-520`) hat ihn. Heute ohne Wirkung, vor der nächsten Aktion ergänzen.
- **S11 · Lieferland widersprüchlich:** `/pages/firmenprojekte` nennt Deutschland und Österreich, Markup und übrige Seiten nur Deutschland. Die Frage zum Lieferland liegt schon beim Inhaber.
- **S12 · Shopify Knowledge Base:** Versand, Rückgabe, Lieferländer und Adresse sind veröffentlicht; Beschreibung, Zielgruppe und Telefon sind unbestätigte Vorschläge. Bestätigen kostet wenig, die Wirkung ist nicht belegt. Beim Telefon zuerst die Nummer prüfen.
- **S13 · Kleinigkeiten:** `addressRegion` fehlt (`sections/header.liquid:368`). Merkmal „2.76 m²“ mit Punkt statt Komma. `vertrag-widerrufen` ohne Beschreibung.
- **S14 · Zwölf Größenseiten** (`/pages/teppich-…x…`) sind fast textgleich. So lassen, aber nicht vermehren.

## Die fünf Arbeitspakete

| # | Paket | Abnahme | Messfenster |
|---|---|---|---|
| 1 | **Brotkrume Produkte** (S1), nur `product-information-content.liquid` und Test | Parkett zeigt „Laminat & Parkett > Parkett“, Laminat entsprechend; Rollenvinyl beginnt mit „Vinylboden“; übrige Produktarten unverändert; sichtbar gleich JSON-LD; Test nach Muster `brotkrume-marke-nach-mass.test.mjs` | keins, sofort möglich |
| 2 | **Blätterlink in Kategorien** (S2), `product-grid.liquid` | rohes HTML hat auf jeder nicht letzten Seite einen `<a href>` zur nächsten; letzte Seite keinen; Nachladen, Filter, Sortierung und Zurück-Knopf wie bisher bei 390 und 1440 px; kein Sprung im Layout | **Kategorie, erst ab 30.12.**, nach PR 3382 |
| 3 | **Zielseiten statt Filter** (S3) | Links der Tabelle führen auf Zielseiten ohne `?filter`; Sortiment vorher verglichen; Wohnzimmer im Footer; jede der fünf neuen Vinylseiten mit mindestens drei passenden Links; `menu:guard` grün | **Kategorie, erst ab 30.12.**; Menü „Teppiche“ nur mit Zustimmung |
| 4 | **Service-Markup je Seite** (S4), `tp-verlegegebiet.liquid` | fünf Seiten, fünf Namen, Adresse gleich Canonical; Preise weiter nur auf der Hauptseite; Radius unverändert; Test je Vorlage | keins, Termin ab 07.01. |
| 5 | **Ratgeberlinks auf Produktseiten** (S5) | Teppichboden, Vinyl, Parkett, Laminat und Maßteppich zeigen je ein bis zwei passende Artikel; kein Link auf 404; Kaufbereich nicht verschoben; die vier Artikel ohne Zulauf erhalten je zwei Links | Produktseite keins; Links in Kategorietexten ab 30.12. |

## Aus den Vorberichten inzwischen behoben

| Befund | Stand |
|---|---|
| Vinyl-Kategoriebilder „No image“ (21.12.) | behoben, `8a3efea5c`, mit Test |
| Weihnachtsschmuck kostet Rechenzeit (21.12.) | Last laut Commit halbiert, `8a3efea5c`; nicht nachgemessen |
| Aufklapp-Skript doppelt (21.12.) | behoben, `fff4b6ef8` |
| Doppelte Marken-Zielseite Maßteppiche (21.12.) | Mischseite ist nicht mehr veröffentlicht |
| Warenkorb ohne noindex, leere Angebotsseite im Index | behoben, `18bf30aa4`, `e9186ba46` |
| Sonderposten falsch als Rollenware ausgezeichnet | behoben, `cf391a786` |
| llms.txt ohne Versand und Widerruf (07.12.) | behoben, live geprüft |
| Shopsuche: Synonyme und Umleitungen | in Arbeit, Entwurf PR 3504 |

**Weiter offen:** keine Produktbewertungen, Search Console nicht als Datenquelle verbunden, Suchvolumen nicht geliefert. `/collections/all` steht noch als Vorgabewert in `sections/tp-zwei-wege.liquid:66` und `sections/tp-service-einstieg.liquid:26`. Die Weiterleitung `teppichboden-wolle-kopie` wurde nicht nachgeprüft.

## Gut umgesetzt (nicht zurückbauen)

- **Preise stimmen überein** (vier Seiten): Rolle 33,90 €/m²; Parkett 209,48 € je Paket mit 2,76 m² (sichtbar 75,90 €/m²); Klickvinyl 84,75 € je 1,73 m² (48,99 €/m²); Maßteppich ab 139 € mit Beispielgröße.
- Raummaß-Varianten bleiben bewusst aus dem Markup (`tp-product-structured-data.liquid:347`). Bewertungen erscheinen nur, wenn es echte gibt.
- robots.txt sperrt keinen KI-Crawler. Preis, Merkmale, FAQ und Lieferzeit stehen im rohen HTML.
- Betrieb vollständig ausgezeichnet: Adresse, Festnetz, Geodaten, Öffnungszeiten mit 24. und 31.12., Umkreis 50 km (`sections/header.liquid:335-462`).
- Canonicals für Filter, Seite 2, Kontakt und Ratgeber stimmen (`snippets/meta-tags.liquid:43-67`).
- Ratgeber verlinken gut auf Kategorien; der Treppen-Ratgeber auf sechs.

## Nicht geprüft

- Theme Check (Abbruch), Googles Test für Rich-Suchergebnisse, tatsächliche Indexierung und Rankings.
- Verhalten mit JavaScript, Ladezeiten, Warenkorb.
- Live: Sonderposten, Wohnteppich, Zubehör und Produkte mit Lieferzeit in Wochen (nur Quelltext).
- Ob die fünf neuen Vinylseiten schon in der Sitemap stehen: beim Abruf wenige Stunden nach Veröffentlichung noch nicht. Ab 27.12. nachsehen.
