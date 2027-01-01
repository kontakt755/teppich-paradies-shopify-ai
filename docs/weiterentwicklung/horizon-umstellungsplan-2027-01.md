# Horizon-Umstellung: Arbeitsplan ab 04.01.2027

Stand 22.12.2026, Repository `503c16d71`, Ziel Horizon 4.5.1. Zahlen, Anhang A und offene PRs am 24.12.2026 auf `053d483dc` nachgezogen; was sich dazwischen geändert hat, steht in [horizon-migration.md](horizon-migration.md#stand-24122026-bis-zum-start). Reine Vorbereitung zu Issue #2088: Am Theme wurde nichts geändert, nichts gepusht, nichts im Browser getestet.

Dieses Dokument sagt, **was an welcher Datei zu tun ist und in welcher Reihenfolge**. Die Grundsatzentscheidungen E1 bis E7 und die Begründung stehen in [horizon-migration.md](horizon-migration.md) und gelten weiter. Wo Zahlen abweichen, gilt dieses Dokument.

## Das Wichtigste

1. **116 Kern-Dateien** sind bei uns verändert (dazu 50 Sprachdateien). 71 davon ergeben beim Zusammenführen Textkonflikte, dazu 10 Sprachdateien.
2. **Die gefährlichen Stellen haben keinen Konflikt.** Beispiel: `assets/product-form.js` läuft ohne Konflikt zusammen und ist danach ein Syntaxfehler, das Kaufformular lädt nicht mehr (mit `node --check` nachgestellt). Die Liste der stillen Brüche steht in Abschnitt 3.
3. **Fünf eigene Kaufwege** (Paket, Rollware, Längen, Einfassung, Unterlage) verlieren die Verbindung zum Warenkorb. Der Paketrechner würde nach einem Farbwechsel die **vorige Variante** in den Korb legen. Eine kleine Ereignis-Brücke fängt das ab, sie wird vorab gebaut (Schritt V2).
4. **Die Farbwerte wandern nicht mit dem Deploy.** `settings_data.json` ist von jedem Push ausgenommen, auch vom Wegwerf-Theme. Weil Live und Preview bei jedem Livegang die Plätze tauschen, braucht auch das **zweite** Theme die neue Datei. Der zweite Upload ist mit E8 freigegeben.
5. **Die Vorarbeiten können am 04.01. beginnen.** E1 bis E10 sind entschieden. Offen sind E11 bis E13, sie werden erst für den Livegang gebraucht (Abschnitt 6).

## 1. Ausgangslage

| Was | Stand |
|---|---|
| Unsere Basis | Horizon 3.5.1, Hersteller-Commit `45c7db5` |
| Ziel | Horizon 4.5.1 vom 14.12.2026, Hersteller-Commit `82b0e07`. Nach E2 zählt die neueste 4.x beim Start von K1; dann ist nur der Unterschied zu 4.5.1 nachzulesen |
| Quelle | `github.com/Shopify/horizon`, Versionshinweise je Version in `release-notes.md` des jeweiligen Commits |

**Dreiwege-Vergleich** (Leerraum am Zeilenende und Leerzeilen am Dateianfang nicht mitgezählt):

| Unser Stand gegenüber 3.5.1 | Hersteller bis 4.5.1 | Code | Vorlagen | Sprachen | Was tun |
|---|---|---:|---:|---:|---|
| geändert | geändert | 98 | 12 | 50 | zusammenführen, Anhang A |
| geändert | gleich | 5 | – | – | unsere Datei behalten |
| geändert | entfernt | 1 | – | – | `snippets/fonts.liquid`: löschen |
| gleich | geändert | 169 | 1 | 1 | Hersteller-Datei nehmen |
| gleich | gleich | 78 | – | – | nichts |
| gleich | entfernt | 2 | – | – | `snippets/color-schemes.liquid`, `assets/product-title-truncation.js`: löschen |
| gelöscht | geändert | 1 | – | – | `sections/header-announcements.liquid`: bleibt gelöscht |
| – | neu | 62 | – | 32 | übernehmen (die 32 Sprachdateien sind neue Sprachen) |
| eigene Datei | – | 572 | 88 | – | bleibt; Kopplung siehe Abschnitt 4 |

71 Dateien haben Konflikte (60 Code, 11 Vorlagen), dazu 10 Sprachdateien. Ohne die Leerraum-Bereinigung sind es 75 plus 10. Die am 22.12. in `horizon-migration.md` genannte Zahl 91 ließ sich damit nicht nachstellen.

**Was 4.x an den Stellen ändert, die uns treffen:**

| Version | Änderung | Trifft bei uns |
|---|---|---|
| 4.0.0 | Farbschemata durch eine Farbpalette ersetzt; Warenkorb-, Varianten- und Filter-Ereignisse durch `@shopify/events` ersetzt; Warenkorb- und Filter-Schublade neu (`theme-drawer`) | Farben, alle Rechner, Filter, Kopfzähler, Messung |
| 4.1.3 bis 4.1.5 | CSS aus `base.css` in Einzel-Snippets verlegt; eigene Esc- und Tastaturbedienung im Menü | eigene Bausteine ohne das passende Snippet; mehrere unserer Eingriffe werden überflüssig |
| 4.2.0, 4.3.0 | Warenkorb nach „Zurück“ neu gezeichnet; Schriften nicht mehr vorgeladen | Artikelzahl im Kopf; `fonts.liquid` entfällt |
| 4.4.0 | Kasse wartet auf offene Mengenänderungen | unsere Mengenfelder heißen anders |
| 4.5.0 | Ladenbestand auf der Produktseite, **standardmäßig an** | nach E7 in 15 Produktvorlagen abschalten |
| 4.5.1 | nicht vorhandene Varianten durchgestrichen | Läufer nach Maß, Größenwahl |

In welcher 4.x-Version der Bildlauf am Desktop vom Fenster in `.page-wrapper` gewandert ist, wurde nicht einzeln bestimmt; in 4.5.1 ist es so.

## 2. Reihenfolge

Jede Zeile ist ein eigener, einzeln prüfbarer Schritt. Die Testpakete T1 bis T10 stehen in Abschnitt 5.

### Vorarbeiten auf 3.5.1, 04. bis 15.01.: einzeln live, für Kunden unsichtbar

| Schritt | Inhalt | Test | Rückweg |
|---|---|---|---|
| **V1** Werkzeug | Dreiwege-Vergleich als `npm run`-Befehl, Hersteller-Commit der Basis im Repository festhalten, Liste der Hersteller-Dateien nach `qa/kern-dateien.json`. Dazu das Skript für die Farbdatei (Kasten unter K4). Rechenweg in Abschnitt 8. Am 18.01. erneut laufen lassen: Was sich seit `503c16d71` geändert hat, in Anhang A neu beschreiben. Nach dem Zusammenführen `node --check` über jede JS-Datei, auch ohne Konflikt | `npm run -s pruefen` | PR zurücknehmen, kein Deploy |
| **V2** Ereignis-Brücke (live bis 06.01. oder erst mit dem Kernwechsel, siehe unten) | Ein eigenes Skript mit zwei Aufgaben. **Empfangen:** wartet bei den neuen Ereignissen `event.promise` ab und sendet dann `variant:update`, `cart:update` und `discount:update` in alter Form; `filter:update` sofort. **Senden:** eine Funktion „Warenkorb geändert“ und „Schublade öffnen“, die alle fünf Kaufwege und der Zuschnitt-Abgleich nutzen. Auf 3.5.1 arbeitet sie mit den alten Ereignissen, die Empfangsseite bleibt dort aus | T2, T3, T4 | Revert-PR und Deploy |
| **V3** Farben entkoppeln | In 16 eigenen Abschnitten das Farbschema-Feld durch ein Farbfeld ersetzen (Werte `scheme-2` → `#f5f5f5`, sonst leer); `--color-primary` und `--color-foreground-heading` selbst definieren; sechs Bausteine von `--color-border` auf eine eigene Linienfarbe umstellen | T1, Bildvergleich | Revert-PR und Deploy |
| **V4** Testlücken schließen | (a) Prüfung, dass eigene Dateien nur auf Ereignisse hören, die jemand sendet. Heutige Tests lösen die alten Ereignisse selbst aus und bleiben deshalb nach der Umstellung grün. (b) Ausgangsbilder für den Bildvergleich, 390/768/1024/1440 px. (c) Preisliste je Warenart, JSON-LD samt Bewertungssternen je Seitentyp und Lighthouse-Werte als Vergleichsstand. (d) Feste Kaufbeispiele als Datei: Adresse, Eingaben und Soll (Variante, Menge, Zeilenpreis, Zeileneigenschaften) für alle Kaufwege aus T2 bis T4. `shop:warenkorb` kennt heute nur vier Wege und kein Vorschau-Theme, beides ergänzen. (e) Prüfung, dass jede in Vorlagen gesetzte Einstellung im Schema existiert. (f) Liste „Vorlage → Beispieladresse“ für T1. Bilder und Preise am 18.01. und nach dem Aktionsende am 01.02. neu ziehen | `npm run -s pruefen` | PR zurücknehmen |
| **V5** Bildlauf | Ab 990 px rollt künftig `.page-wrapper` statt des Fensters. Kleine Hilfsfunktion für `tp-nach-oben`, `tp-sticky-kontakt`, `tp-sample-request`, `tp-zubehoer-produkte` | T1 | Revert-PR und Deploy |
| **V6** Kern-Ruhe absichern | Prüfung in `pruefen` und in der PR-Validierung: Ab dem 18.01. schlägt jeder PR gegen `main` fehl, der eine Datei aus `qa/kern-dateien.json` ändert. Ausnahme nur mit Ja des Benutzers, dann am selben Tag im Zweig nachziehen. Hinweis in `AGENTS.md` und im Skill `theme-regeln` schon am 04.01. | eigener Test der Prüfung | Schalter aus |

V2 bis V5 sind auf 3.5.1 wirkungsgleich und dürfen vor dem Kernwechsel live gehen. V2 greift in den Kaufweg ein: Review vor dem Merge, und live entweder **bis 06.01.** oder erst mit dem Kernwechsel, denn vom 07. bis 31.01. läuft die Winterschluss-Aktion.

**Warum V6 nötig ist:** In den zwei Wochen vor dem 22.12. gab es auf `main` 457 Merges, dabei wurden 34 Kern-Dateien geändert. Ohne Sperre hält die Ruhe nicht.

### Kernwechsel, 18.01. bis 01.02.: ein Zweig, ein Wegwerf-Theme

Ab dem 18.01. gilt die Kern-Ruhe (E5). Die gesperrten Dateien sind genau die aus Anhang A, dazu alle übrigen Hersteller-Dateien. Eigene `tp-`Dateien werden täglich in den Zweig gezogen. Jeder Schritt ist ein eigener Commit; Rückweg bis K4 ist immer „Commit zurücknehmen“ oder „Zweig verwerfen“, live ändert sich nichts.

Das Wegwerf-Theme ist eine Kopie des Live-Themes, damit Einstellungen und App-Einbettungen dabei sind. Review je Schritt (V2, K1d, K1g), nicht einmal am Ende. Tests, die alte Kern-Zeilen suchen, werden je Schritt einzeln geklärt, nie gesammelt angepasst.

| Schritt | Inhalt | Danach prüfen |
|---|---|---|
| **K1a** Hersteller-Stand | 171 unveränderte Dateien ersetzen, 62 neue Code-Dateien übernehmen, 3 löschen, ungenutzte CSS-Dateien `product-hotspots.css` und `layered-slideshow.css` löschen. 32 neue Sprachen weglassen, solange der Shop sie nicht anbietet | `node --check` über alle JS-Dateien; die Seite muss hier noch nicht laufen |
| **K1b** Grundgerüst und Farben | `theme.liquid`, `scripts.liquid`, `base.css`, `theme-styles-variables`, `settings_schema.json`; Palette nach der Tabelle in Anhang C. Der frühere Schritt K2 geht hier auf: Ohne Palette ist kein Bildvergleich möglich. Farbfelder in allen Vorlagen per Skript umstellen (532 Werte in 83 Dateien, davon 357 leer, 164 `scheme-1`, 7 `scheme-2`, 1 `scheme-6`, 3 sonstige). Ebenso `inherit_color_scheme` (295 Werte) und die `color`-Felder, die es im Ziel-Schema nicht mehr gibt (laut Gegenprüfung 386 von 488). Das Skript protokolliert jeden entfernten Wert; alles andere, was das Schema nicht kennt, ist ein Fehler beim Zusammenführen | T1 |
| **K1c** Kopf, Menü, Fuß | vor dem Warenkorb, weil dessen Schublade aus `header-actions` ausgezogen ist | T5 |
| **K1d** Preis und Karten | `price.liquid` behält unsere Logik; `product-card`, `card-gallery` | T2, T6 |
| **K1e** Kategorie, Filter, Suche | `facets.js`, `paginated-list.js`, `main-collection`, `list-filter`, `search-results` | T6, T7 |
| **K1f** Produktseite | Galerie, Variantenwahl, `product-information` | T3, T8 |
| **K1g** Warenkorb und Kauf | `cart-products`, `cart-summary`, neue `cart-drawer.liquid`, `sticky-add-to-cart.js`, `product-form.js`; Brücke auf die neuen Ereignisse schalten | T2, T3, T4 |
| **K1h** Vorlagen, Texte, SEO | `show_physical_stores: false` in 15 Produktvorlagen und als Standard im Schema, damit neue Vorlagen es erben; `article.json`, Sprachdateien (Sie-Form, „Inkl. MwSt.“) | T1, T8 |
| **KP** Deploy-Probe, bis 27.01. | An einer Kopie des Preview-Themes, siehe „Probe“ unten. Ohne bestandene Probe kein K4 | Protokoll mit Prüfsummen |
| **K3** Abnahme | alle Pakete T1 bis T10 im Wegwerf-Theme, Bildvergleich, Theme-Check-Baseline neu, Sichtprüfung durch den Inhaber | T1 bis T10 |

**Entscheid am Freitag, 29.01.:** Sind K1a bis K1h, KP und K3 bis dahin nicht so weit, dass am Montag nur noch die Abnahme fehlt, gilt der Ausweichtermin.

### Livegang K4: Dienstag 02. bis Donnerstag 04.02.2027 (Ausweichtermin 09. bis 11.02.)

Der normale Deploy reicht hier nicht. Aus `workflow/cli.mjs` und `workflow/core.mjs` folgt:

- Der Push lässt `settings_data.json` aus und löscht keine Dateien. Die Kette bricht ab, wenn auf dem Theme Dateien liegen, die es im Repository nicht mehr gibt (`PREVIEW_DIFF`), oder wenn Shopify die Einstellungsdatei beim Push selbst umschreibt (`PREVIEW_SETTINGS`).
- `workflow:live` vergleicht die Einstellungsdatei mit dem Stand der letzten Preview-Prüfung. Wer sie danach hochlädt, scheitert an `PREVIEW_SETTINGS_DRIFT`.
- `workflow:preview` und `workflow:live` laufen nur aus `main`. Vom Migrationszweig geht nur `workflow:scratch`, und das prüft weder die Einstellungsdatei noch die Dateigleichheit.

**Probe KP:** Deshalb die beiden Prüfungen von Hand nachstellen.

1. Vom Zweig per `workflow:scratch` auf die Kopie pushen, Prüfsumme von `settings_data.json` vorher und nachher vergleichen.
2. Neue Farbdatei gezielt hochladen, **noch einmal** pushen, wieder vergleichen. Schreibt Shopify die Datei erneut um, ist Schritt 6 unten nicht erfüllbar. Dann muss vorher die Deploy-Kette angepasst werden (kritischer PR, Ja des Benutzers).
3. Das ganze Theme holen und mit dem Zweig vergleichen (`theme:diff`). Bei Abweichungen den Zweig angleichen.
4. **Offen: Rückweg-Probe.** Mit dem Befehl unten geht sie nicht: Er kennt keinen Halt vor dem Veröffentlichen. Ohne `--execute` bricht er sofort ab (`LIVE_APPROVAL`), mit `--dry-run` ebenso (`LIVE_DRY_RUN_BLOCK`). Bis zum 27.01. einen der beiden Wege festlegen:
   - Prüfmodus für den Rückweg in die Deploy-Kette bauen, mit Test (kritischer PR, Ja des Benutzers), dann proben und die Zeit messen.
   - Oder den Klick im Shopify-Admin als ersten Weg festlegen und vorher notieren, wer ihn macht und wie das Theme genau heißt.

**Farbdatei nie von Hand und nie auf Vorrat bauen.** In ihr stehen auch Lieferpause, Versandwerte und App-Einbettungen, die im Admin gepflegt werden. Ein Skript nimmt die **am selben Tag** vom Live-Theme geholte Datei und stellt nur die Farben um. Gegenprobe im selben Lauf: Außer den entfallenen und neuen Farbfeldern ist kein Wert anders. Es läuft für das Wegwerf-Theme und am Morgen von K4. Für den zweiten Upload (E8) wird die Datei des dann laufenden 4.x-Themes unverändert übernommen.

**Ablauf am Tag** (abgeleitet, erst mit KP belegt):

1. Migrationszweig am Morgen nach `main` mergen, nicht früher. Ab da mergt niemand sonst, bis Live durch ist. Das Deploy-Fenster schützt höchstens 60 Minuten, deshalb alle Sitzungen vorher anschreiben. `workflow:doctor`: Einstellungen von Live und Preview müssen gleich sein. Beide Fassungen sichern.
2. Live-Theme duplizieren („Rückweg 3.5.1“, bis 31.03. behalten), damit der Rückweg auch den zweiten Upload überlebt (E12).
3. Die fünf in K1a gelöschten Dateien vom Preview-Theme entfernen (E11).
4. `workflow:preview` bringt den neuen Code. Bricht es an den Einstellungen ab, ist das an dieser Stelle zu erwarten.
5. `settings_data.json` aus dem Skript **einmal** gezielt auf das Preview-Theme laden (Freigabe E4), Schritt protokollieren.
6. `workflow:preview` erneut, damit der Prüfstand zur neuen Datei passt. Erst dieser Lauf zählt.
7. `workflow:live`, danach den öffentlichen Shop ohne Preview-Parameter mit T1 bis T10 in Kurzform prüfen. 48 Stunden Kaufmessung und Fehlermeldungen beobachten, sieben Tage täglich Search Console, abgelehnte Artikel im Merchant Center und Conversions der Anzeigen gegen die Vorwoche.

**Abbruch:** Ist das neue Theme bis 12 Uhr nicht live, wird der Merge per Revert-PR zurückgenommen. Sonst steht `main` auf 4.x, live auf 3.5.1, und keine andere Sitzung kann mehr ausrollen.

`workflow:doctor` meldet zwischen Schritt 5 und dem Ende der Ruhezeit abweichende Einstellungen. Das ist dann richtig so und kein Grund, sie anzugleichen.

**Rückweg nach dem Livegang:** Das alte Live-Theme liegt mit altem Code **und** alten Farben als Preview bereit. Das geht nur, solange kein weiterer Deploy lief, daher sieben Tage kein Theme-Deploy (E5).

- **Auslöser, einer genügt:** Ein Kaufweg legt nichts oder das Falsche in den Korb, die Kasse ist nicht erreichbar, ein Preis ist falsch, oder 24 Stunden keine Kaufmessung bei normalem Besuch.
- **Befehl:** Der normale Aufruf scheitert, weil es für das alte Theme keinen gültigen Prüfstand gibt. Aus dem Deploy-Worktree: `node workflow/cli.mjs live --theme-id <altes Live-Theme> --skip-preview-evidence --approve-live --approval-text "PUBLISH LIVE" --execute --p0 0 --p1 0`. Der Schalter steht im Code, wurde für diesen Zweck aber noch nicht benutzt und hat keinen Test. Er schaltet auch die Prüfung ab, ob das Ziel das geprüfte Preview-Theme ist: Die ID vorher gegen `domains/shopify/live-theme.json` lesen, ein Tippfehler kann ein anderes Theme veröffentlichen.
- **Wenn der Befehl hängt:** Er lässt zuerst Tests und Theme Check laufen. Am 22.12. dauerte das auf dem ausgelasteten Mac über fünf Minuten und endete mit zwei Fehlern, die nur von der Last kamen. Deshalb am Livegangstag keine anderen schweren Läufe, und als schnellster Weg veröffentlicht der Benutzer das alte Theme im Shopify-Admin (Onlineshop → Themes → Veröffentlichen).
- **Danach sofort:** Shop prüfen, `live-theme.json` buchen, den Merge per Revert-PR zurücknehmen. Bis dahin kein Deploy, sonst kommt 4.x wieder.
- **Wer entscheidet:** offen, E13.

**Nach den sieben Tagen:** Vor dem ersten normalen Deploy braucht auch dieses zweite Theme die neue Farbdatei und das Löschen der fünf Dateien. Sonst ginge der nächste Livegang mit den Standardfarben des Herstellers online. Der zweite Upload ist dafür freigegeben (E8): vorher sichern, danach vergleichen, protokollieren.

### Nacharbeiten, ab Mitte Februar

| Schritt | Inhalt | Test |
|---|---|---|
| **N2** Aufräumen | überflüssige Eingriffe entfernen (Anhang B), Skill `theme-regeln` und Lessons nachziehen | `npm run -s pruefen`, T2 |
| **N3** Brücke abbauen | eigene Skripte einzeln auf die neuen Ereignisse umstellen; eilt nicht | T3, T4 |
| **N4** Neue Funktionen | nach E7 einzeln entscheiden | je Funktion |

## 3. Stille Brüche: kein Konflikt, kein Fehler, trotzdem falsch

Das ist die Prüfliste für K1. „U“ = unser Stand, „Z“ = Hersteller 4.5.1, „M“ = Ergebnis des automatischen Zusammenführens. Weitere Fallen je Bereich: Anhang B.

| Nr. | Was passiert | Beleg | Schritt |
|---|---|---|---|
| **S1** | Kaufformular lädt nicht: Aufruf einer Methode, die es nicht mehr gibt | M `assets/product-form.js:617`, mit `node --check` bestätigt | K1g |
| **S2** | Paketrechner und Farbnummer bleiben nach einem Farbwechsel auf der alten Variante, falsche Ware im Korb | U `blocks/paket-auswahl.liquid:1411`, `assets/tp-farbe.js:14` | V2 |
| **S3** | Ereignisse nur umzubenennen reicht nicht: Sie kommen jetzt **vor** der Serverantwort, die Daten erst mit `event.promise` | Z `assets/variant-picker.js`, `fetchUpdatedSection` | V2 |
| **S4** | Nach dem Kauf öffnet die Schublade nicht, Paketkäufe springen auf `/cart`: `cart-drawer-component` hat kein `open()` mehr | Z `assets/cart-drawer.js`; U `blocks/paket-auswahl.liquid:1216` | V2 |
| **S5** | Kasse bleibt nach dem Entfernen eines Maßteppichs gesperrt | U `assets/tp-zuschnitt-abgleich.js:114`, `snippets/tp-cart-gruppe.liquid:137` | V2, K1g |
| **S6** | Kopf zeigt statt der Artikelzahl die Menge in 0,01 m² (10 m² = 1000), auch in der **neuen** Schublade und nach „Zurück“ | Z `assets/cart-icon.js:72, 171`, `snippets/cart-drawer.liquid:83` | K1g |
| **S7** | Preisklassen, Leistenfilter, Teppich-Rechner, Boden-Auswahl und Standardteppiche reagieren nicht mehr auf Filter: auch `filter:update` entfällt. Das fehlte im bisherigen Plan | Z `assets/events.js`; U `assets/tp-preisklassen.js:19` | V2 |
| **S8** | Ab 990 px ist `window.scrollY` immer 0: Kaufleiste, „Nach oben“ und Kontaktleiste reagieren nicht | Z `assets/scroll-container.js`, `assets/base.css`; M `assets/sticky-add-to-cart.js:845` | V5, K1g |
| **S9** | Fuß wird schwarz, wenn nur das Farbschema gestrichen wird: Standard ist die Textfarbe | Z `sections/footer.liquid:180` | K1b, K1c |
| **S10** | Feine Linien werden dunkel: `--color-border` ist jetzt die Textfarbe | Z `snippets/color-palette.liquid` | V3 |
| **S11** | Produktseiten nennen von selbst Läden mit Bestand | Z `blocks/buy-buttons.liquid:482` | K1h |
| **S12** | Artikel mit der Standardvorlage verlieren Titel und Inhalt. Der Ratgeber ist nicht betroffen, er nutzt `article.ratgeber.json` mit eigenem Baustein | Z `sections/main-blog-post.liquid:24` | K1h |
| **S13** | Rechenpreise je 0,01 m² und SKU landen in den Suchmaschinen-Daten, wenn bei den drei Produkt-Abschnitten der Hersteller-Stand genommen wird | U `sections/product-information.liquid:3` | K1f |
| **S14** | Kartenklick öffnet eine andere Farbe als die gezeigte, wenn der Hersteller-Link gewinnt | Z `snippets/product-card.liquid:86` | K1d |
| **S15** | Menükacheln ohne Kollektionsbild stapeln sich in einer Spalte; bei Linoleum und Kontakt droht ein falsch geschlossenes `span` | M `snippets/mega-menu-list.liquid:177`, `blocks/_header-menu.liquid:131` | K1c |
| **S16** | Sortierung hat zwei `connectedCallback`, das erste ist wirkungslos; „Zurück“ bricht mit einem Fehler ab | M `assets/facets.js:815, 821` und `:321` | K1e |
| **S17** | Farben fehlen in jedem Wegwerf-Theme, weil auch `workflow:scratch` die Einstellungsdatei auslässt. Sie muss dort gezielt hochgeladen werden | `workflow/core.mjs:358` | K1b |
| **S18** | „Zurück“ aus einem Produkt landet an der falschen Stelle, wenn nur eine der beiden Dateien unseren Eingriff behält: `product-card.js` schaltet die Bildlauf-Wiederherstellung des Browsers ab und merkt sich den Rücksprung, `paginated-list.js` springt zur Karte und schaltet sie wieder ein | U `assets/product-card.js:507`, `assets/paginated-list.js:83` | K1e |

## 4. Eigene Dateien, die am Kern hängen

| Kopplung | Betroffene eigene Dateien | Folge und Schritt |
|---|---|---|
| Warenkorb **senden** und Schublade öffnen | `tp-einfass-konfigurator.js`, `tp-laengen-zuschnitt.js`, `tp-rollware-rechner.js`, `tp-unterlage-vorschlag.js`, `tp-zuschnitt-abgleich.js`, `paket-auswahl.liquid` | bricht; V2 |
| Warenkorb **empfangen** (`cart:update`, `discount:update`, `dialog:open/close`) | `tp-zuschnitt-abgleich.js`, `tp-laengen-zuschnitt.js`, `tp-muster-grenze.js`, `tp-cart-artikelzahl.js`, `tp-funnel-events.liquid`; dazu unser Eingriff in die Kern-Datei `product-list.liquid` („Passend dazu“) | bricht still; V2, K1g |
| Variantenwechsel (`variant:update`) | `paket-auswahl`, `tp-farbe.js`, `tp-farbauswahl.js`, `tp-einfass-konfigurator.js`, `tp-laengen-zuschnitt.js`, `tp-leisten-vorschau.js`, `tp-leisten-farbwahl.js`, `tp-nachmass-hinweis.js`, `tp-mass-kaufangaben.js`, `tp-groessen.js`, `tp-groessen-form`, `tp-zubehoer-menge`, `tp-teppich-struktur`, `tp-kanten-leiste`, `tp-einfass-wechsel`, `tp-funnel-events` | bricht still, mit der Brücke unverändert nutzbar; V2 |
| Filter (`filter:update`) | `tp-preisklassen.js`, `tp-leisten-filter.js`, `tp-teppich-rechner.js` (2 Stellen), `tp-boden-auswahl`, `tp-standardteppiche-einstiege` | bricht still; V2 |
| Farbschema-Feld | `tp-leisten-beratung`, `-einstiege`, `-hero`, `tp-merkliste`, `tp-nadelfilz-stufen`, `tp-preisklassen`, `tp-service-einstieg`, `tp-verlegegebiet`, `tp-verlegeservice`, `tp-verlegeservice-kontakt`, `tp-widerruf`, `tp-zubehoer-hero`, `-kacheln`, `-produkte`, `tp-zuletzt-angesehen`, `tp-zwei-wege`; dazu `tp-flor-navigation`, `tp-zuletzt-group.json` | Feldtyp entfällt; V3 |
| Entfallene Farbvariablen | `tp-boden-rechner.css`, `tp-rollware-rechner.liquid`, `tp-cart-beratung`, `price_custom`, `tp-card-title`, `tp-product-h1` | fällt auf Ersatzfarbe zurück; V3 |
| `--color-border` | `tp-anfrage-formular`, `tp-perfect-mix`, `tp-cart-beratung`, `tp-muster-beratungsanfrage`, `tp-nadelfilz-stufen.css`, `tp-zubehoer-produkte.css` | Linien zu dunkel; V3 |
| Bildlauf des Fensters | `tp-nach-oben`, `tp-sticky-kontakt`, `tp-sample-request.js`, `tp-zubehoer-produkte` | V5 |
| Linkstil `link` heißt `button-unstyled` | `tp-start-abschnitte.css:567`, `tp-mobil.liquid:78, 184, 195`, `index.json`, `cart.json` | Gestaltung fehlt; K1b |
| Kopf-Markup | `tp-nav.css:941, 1058`, `tp-menue-tastatur.js` | Logo, rote Linie, Pfeil nach unten; K1c |
| Karten-Hülle | `tp-mass-finder.css:82` | Selektor greift nicht; K1e |
| Styles aus `base.css` | `tp-farbauswahl` → `dialog-styles`; `price_custom` → `price-styles`, `payment-terms-styles`; vorsorglich `tp-zuletzt-angesehen` und Merkliste → Kartenstile | Snippet mitrendern; K1d, K1f |
| Importmap | `@theme/tp-cart-artikelzahl` | muss in die neue `scripts.liquid`, sonst laden Kopfzähler und Kopf-Skript nicht; K1b |

**Entwarnung:** Die Rechenlogik der Rechner hängt nicht am Kern. Alle geprüften Galerie-Selektoren und die Karten-Selektoren aus `tp-kartenraster` gibt es weiter. Gekürzte Kartentitel hängen nicht an der entfallenen Komponente `product-title`.

## 5. Testpakete

Immer Desktop 1440 und Handy 390 px, T2 bis T4 und T8 am Handy zusätzlich in WebKit (Safari), bei Kopf, Raster und Kaufleiste auch 768, 989/990, 1024 und 1099/1100 px, weil dort Umschaltgrenzen liegen. Vorhandene Werkzeuge: `npm run qa` (15 Seiten), `qa:visual`, `sales:check`, `shop:warenkorb` (Meterware, Teppich nach Maß, Paket, Muster), `qa:mass-auswahl` (Teppich nach Maß auf nachgebauter Seite, Chromium und WebKit; prüft unser Skript, nicht den neuen Kern), `seo:check`, `menu:guard`, `lighthouse:messen`. Das letzte misst nur den Live-Shop, keine Vorschau: also am Tag vor und am Tag nach K4 messen.

| Paket | Inhalt | Bestanden, wenn |
|---|---|---|
| **T1** Grundlauf | 15 QA-Seiten **und eine Beispielseite je Vorlage** (17 Produkt-, 40 Kollektions-, 30 Seitenvorlagen, die QA-Seiten decken nur einen kleinen Teil ab), Konsole, Überlauf, Bildvergleich, Fuß, Badges, Trennlinien, „Nach oben“ | keine neuen Konsolenfehler, Abweichungen einzeln erklärt |
| **T2** Rechner und Preis | je ein festes Rechenbeispiel für Paketware, Rollware, Längenzuschnitt, Teppich nach Maß, Einfassung, Leisten; Preis auf Karte, Produktseite, Suche, Korb | Menge, Paketzahl und Endpreis auf den Cent wie vorher |
| **T3** Varianten und Muster | Farbe wechseln, **danach** kaufen; schnell hintereinander wechseln; Muster einzeln und mit Rolle; Mustergrenze 2 bei Vinyl | Variante und Farbnummer in der Korbzeile entsprechen der Auswahl |
| **T4** Warenkorb | alle fünf Kaufwege und Standardknopf; Schublade öffnet; Artikelzahl; Menge ändern und sofort zur Kasse; Maßteppich-Gruppe entfernen; Rabattcode gültig und ungültig; „Zurück“ | Kasse erreichbar, Zahl stimmt, Kaufmessung einmal je Kauf. Kein echter Kauf; den Klick zur Kasse mit Klarna macht nur ein Mensch |
| **T5** Menü | Mega-Menü mit Maus und Tastatur, Esc, Kacheln, Linoleum und Kontakt, Handy-Menü, Suche im Kopf, klebender Kopf | `menu:guard` grün, jede Ebene per Tastatur erreichbar |
| **T6** Kategorie und Karten | Filter setzen, zurück, sortieren, Endlos-Laden; Preisklassen; Kartenklick; Plaketten | Trefferzahl und Adresse passen zusammen, Karte öffnet die gezeigte Farbe |
| **T7** Suche | Schnellsuche, Ergebnisseite, kein Treffer, Tastatur, Handy-Lupe | Trefferarten wie vorher |
| **T8** SEO und Bedienhilfe | JSON-LD, Canonical, Titel, noindex je Seitentyp gegen den Stand aus V4; axe auf drei Produktseiten; Lighthouse; Sterne in den Suchmaschinen-Daten; zehn Zielseiten aus dem Produkt-Feed mit `?variant=` | je Produktseite genau ein Product oder ProductGroup und eine BreadcrumbList; kein Preis je 0,01 m²; sichtbarer Preis gleich Feed-Preis; LCP und CLS im Median von fünf Läufen höchstens 10 % schlechter |
| **T9** Anfragen und Messung | Formulare Kontakt, Verlegeservice und Musterberatung, Newsletter, Anruf und WhatsApp, Cookie-Banner und Widerruf, „Vertrag widerrufen“. Die vier Bausteine `tp-herkunft`, `tp-cookie-widerruf`, `tp-lead-events`, `tp-funnel-events` hängen an `theme.liquid`, die von Hand zusammengeführt wird | je Aktion genau ein Ereignis wie im Stand aus V4, ohne Einwilligung keines; Testanfrage kommt im Postfach an |
| **T10** Apps | Bewertungen, App-Einbettungen, Chat, Zahlungshinweise | sichtbar wie vorher, keine neuen Konsolenfehler |

## 6. Entscheidungen

**Entschieden am 22.12.2026 (Benutzer im Chat: „alle wie empfohlen“).** Es gilt jeweils die rechte Spalte. E1 bis E7 stehen in [horizon-migration.md](horizon-migration.md).

| Nr. | Frage | Entschieden |
|---|---|---|
| **E8** | Darf `settings_data.json` ein **zweites** Mal gezielt hochgeladen werden, und zwar nach den sieben Ruhetagen auf das dann alte Theme? E4 erlaubt nur einen Upload. | Ja, einmalig. Ohne ihn zeigt der erste normale Deploy danach falsche Farben. Vorher sichern, danach vergleichen, wie bei E4. |
| **E9** | Was gilt für neue Gestaltung, vor allem den Luxus-Entwurf (PR #3363)? Er ändert `theme.liquid`, `settings_schema.json`, `tp-gestaltung` und viele Vorlagen, also dieselben Dateien. | Entweder bis Freitag 15.01. fertig und live, oder erst nach der Ruhezeit ab Mitte Februar. Nicht gleichzeitig: Sonst ist kein Vorher-Nachher-Vergleich möglich (E6). |
| **E10** | Am Desktop liegt der Warenkorb in 4.x neben der Seite und schiebt sie zur Seite, statt sie abzudunkeln. So übernehmen? | Ja, nach Ansicht im Wegwerf-Theme. Ein Umbau zurück wäre ein neuer großer Kern-Eingriff. |

**Offen, gebraucht bis zum 29.01.2027** (aus der Gegenprüfung vom 22.12.):

| Nr. | Frage | Empfehlung |
|---|---|---|
| **E11** | Dürfen fünf nicht mehr benutzte Dateien je einmal vom Preview-Theme gelöscht werden, in K4 und vor dem ersten Deploy nach der Ruhezeit? `snippets/fonts.liquid`, `snippets/color-schemes.liquid`, `assets/product-title-truncation.js`, `assets/product-hotspots.css`, `assets/layered-slideshow.css` | Ja, mit Protokoll. Ohne das Löschen bricht der Deploy ab. |
| **E12** | Dürfen bis 31.03. drei zusätzliche Theme-Kopien im Shop liegen: Wegwerf-Theme, Kopie für die Probe, „Rückweg 3.5.1“? | Ja. Vorher zählen, ob die Theme-Grenze des Shops reicht. |
| **E13** | Darf die Sitzung bei einem der vier Auslöser aus Abschnitt 2 ohne Rückfrage auf das alte Theme zurückschalten und danach melden? | Ja. Jede Minute mit kaputtem Kaufweg kostet Bestellungen. |

**Aus E6 und E7 abgeleitet, keine neue Frage** (alles bleibt wie heute): Schublade bleibt nicht über Seitenwechsel offen (`no-persist`), kein Ladenbestand auf Produktseiten, kein Block für Pflichthinweise, nicht vorhandene Varianten werden nicht zusätzlich durchgestrichen, Mauszeiger-Farben der Knöpfe über eigene CSS-Variablen wie bisher.

**Vor dem 18.01. gemergt oder zurückgestellt:** alle offenen PRs, die Kern-Dateien ändern. Am 24.12. sind das acht: #3301, #3343, #3363, #3382, #3386, #3483, #3492, #3515 (Dateien und Abhängigkeiten: [horizon-migration.md](horizon-migration.md#offene-prs-mit-kern-dateien)). Am 15.01. neu auflisten.

## 7. Ungeprüft

- Nichts wurde gerendert. Alle Aussagen kommen aus dem Quelltextvergleich; ausgeführt wurden der Dreiwege-Vergleich und `node --check` auf die vier konfliktfrei zusammengeführten JS-Dateien (drei in Ordnung, `product-form.js` nicht).
- Die Ereignis-Brücke und die Deploy-Folge für K4 sind entworfen, nicht erprobt.
- Parameter der neun Kern-Snippets, die eigene Bausteine aufrufen. Die Parameterliste im Kopf der Dateien ist gleich geblieben, das Verhalten wurde nicht verglichen.
- Ein neuer Aufwand in Tagen. Die 11 bis 15 Tage aus dem alten Plan galten für Ziel 4.1.3 und ohne V5, V6 und KP. Nach K1b neu schätzen.
- Ob Shopify alte Felder (`color_scheme`, `color`) in Vorlagen beim Hochladen ablehnt oder still streicht. Streicht es sie, schlägt `PREVIEW_DIFF` an.
- Ob die Farbwerte im Live-Theme mit der Datei im Repository übereinstimmen. Vor K1b vom Live-Theme holen.
- Ob das ausgelagerte CSS je Seite geladen wird. Am 22.12. lud der Shop auf drei Seiten dieselbe Gesamtdatei.
- Ob bei mehreren geänderten Mengen und sofortigem Klick zur Kasse wirklich eine Menge verloren geht (T4).
- Wie viele Blogartikel die Standardvorlage nutzen (S12).
- Verhalten der Apps und der Einwilligung mit dem vom Shopify-CDN geladenen `@shopify/events`. Die Adresse ist erreichbar, mehr wurde nicht geprüft.
- Neun der zehn Sprachdatei-Konflikte wurden nur gezählt oder als Stichprobe gelesen.

## 8. Nachrechnen

Hersteller-Repository klonen, `45c7db5` und `82b0e07` mit `git archive` entpacken, unseren Stand danebenlegen, je Datei `git merge-file -p unser basis ziel` und Zeilen mit `<<<<<<< ` zählen. Vorher Leerraum am Zeilenende und Leerzeilen am Anfang und Ende entfernen. Danach `node --check` über alle zusammengeführten JS-Dateien. Für die Kopplungen: Namen (CSS-Variablen, Klassen, Einstellungen, Snippets, Exporte), die es in der Basis gibt und im Ziel nicht, in allen Dateien suchen, die nicht zum Kern gehören.

Zeilenangaben beziehen sich auf `503c16d71` (in Abschnitt 3 für `paket-auswahl.liquid`, `product-form.js` und S18 auf `053d483dc`) und können sich bis Januar verschieben.

---

# Anhang A: Jede geänderte Kern-Datei

`U:`/`unser` = unser Stand, `Z:`/`ziel` = Hersteller 4.5.1, `M:`/`m/` = Ergebnis des automatischen Zusammenführens. „Falle n“ verweist auf die Liste desselben Bereichs in Anhang B. „K“ = Zahl der Konflikte.

## A: Warenkorb, Preis, Kaufweg

| Datei | Unsere Änderung (Art, Zweck) | Hersteller bis 4.5.1 an diesen Stellen | Zusammenführen | Risiko |
|---|---|---|---|---|
| assets/cart-drawer.js | Artikelzahl ansagen; kein Öffnen beim Zuschnitt-Abgleich; Scrollsprung-Schutz (`history.scrollRestoration`); Haften misst `.tp-drawer-kasse`, Schwelle 0,7 | Neu geschrieben: nur noch Auto-Öffnen und Haften, Fenster gehört `theme-drawer`; Ansage in `header-actions.js`; kein `pushState` mehr | Hersteller nehmen. Neu einsetzen: Schwelle und Messung der `.tp-drawer-kasse` in `#updateStickyState`; `ADD_TO_CART_SELECTOR` (Z:10) um unsere Kaufknöpfe erweitern. Rest entfällt | hoch |
| assets/component-cart-items.js | Gruppen gemeinsam entfernen (`updates` an `/cart/update.js`), Kassensperre bei Waisen, Neuladen bei 422 ohne sections, Fokus im leeren Korb | `updateQuantity` ist async mit Promise-Ereignis; Neurendern statt Fehler ohne sections (Z:375); Kasse wartet auf Mengen (Z:449); bfcache-Neurendern | Hersteller nehmen. Von Hand neu: Gruppen (Body, URL, alle `lines` im Ereignis; `abwaehlbar` aus `data-tp-abwaehlbar` in `#gruppenKeys`, sonst nimmt das Entfernen der Fussleiste wieder den Boden mit), Sperre, Fokus. Sperre am besten in `#updateCartQuantitySelectorButtonStates` (Z:637). Neuladen entfällt. **Seit 22.12. zusätzlich neu einsetzen:** eigener Timer je Zeile, Anfragen nacheinander mit 20-Sekunden-Grenze, Zeilen-Key (`id`) statt Zeilennummer (Z:336 sendet `line`, Z:50 hat einen gemeinsamen Timer). Sonst trifft eine schnelle Mengenänderung die falsche Zeile | hoch |
| assets/cart-icon.js | Blase zeigt Artikel statt Menge in 0,01 m² | Liest `cart.totalQuantity` nach `event.promise`; neu `#reconcileHistoryCart` mit `item_count` (Z:171) | Hersteller nehmen, an **beiden** Stellen Artikelzahl einsetzen; Laufzähler durch `#cartRenderRevision` ersetzen | hoch |
| assets/header-actions.js | Ansage nennt Artikelzahl | Liest `cart.totalQuantity` (Z:57); dazu `aria-expanded` für den Korbknopf | Hersteller nehmen, in `.then` die Artikelzahl einsetzen | mittel |
| assets/product-form.js | Rettung, wenn eine Preis-App den Antwortkörper schon verbraucht hat (seit Ausgangsstand 12.08.) | Kaufweg neu mit `deferredEventPromise`; `#fetchAndUpdateCartQuantity` heißt `#refreshCart` (Z:267), `CartAddEvent` weg | **Merge läuft konfliktfrei und ist kaputt** (Falle 1). Hersteller nehmen; Rettung nur bei Bedarf neu: `#refreshCart()` und `deferredEventPromise.resolve`. **Seit 22.12. zusätzlich neu einsetzen:** Sperre gegen Doppelklick (`#legtEin`, sonst zwei Stück im Korb) und 20-Sekunden-Grenze | hoch |
| assets/sticky-add-to-cart.js | +810 Zeilen: eigene Kaufleiste (Rechner als Ziel, Gesamtpreis, Musterknopf, Maßfeld-Sprung, eigene Sichtregel, Bestätigung nur des eigenen Kaufs) | `productSelect` statt variant-Ereignisse; `#updateStickyBar` mit `#footerInView`; Chat-Prüfung; Rücksetzen erst nach Promise | Unsere Fassung behalten, von Hand auf neue Ereignisse und Scroll-Container heben (Fallen 5, 6); 8 Konflikte | hoch |
| assets/section-renderer.js | Ein Wort: `await morphSection` | Macht es selbst (Z:113), dazu Abbruch laufender Abrufe | Hersteller nehmen, Eingriff entfällt | niedrig |
| blocks/_cart-summary.liquid | Vier Teile (Hinweise, Kasse, Schnellkauf, Zahlung); feste Kassenleiste am Handy, haftend am Desktop; Höhenskript | Schema auf Einzelfarben; Kopf-Selektor `#header-group:has(…) ~ *`; Höhe/Polster bei `extend` geändert | Merge konfliktfrei, aber unser Kopf-Selektor (U:179) greift nicht mehr: auf Hersteller-Muster umstellen (Falle 7) | mittel |
| blocks/buy-buttons.liquid | Block verbergen bei Paketware/Mustern; Sonderposten-Regeln (Menge 1, Texte, Kaufsperre); Farbnummer-Properties | Abholung als `theme-drawer`; neu „Filialbestand“, standardmäßig an (Z:482); viele Farbfelder für Gutscheine | Merge konfliktfrei, unsere Klammer umschließt den neuen Abholteil. In allen Produktvorlagen `show_physical_stores: false` setzen (Falle 8) | hoch |
| blocks/price.liquid | €/m² bei Paketware, „ab“-Preis Maßteppich, Preis-Typografie | Farbfeld statt Auswahl; `text-block-styles`, `payment-terms-styles`; Rest gleich | Hersteller nehmen, unseren Zweig und unser Stylesheet neu einsetzen (1 Konflikt); zusätzlich `price-styles` rendern | mittel |
| blocks/payment-icons.liquid | Sichtbare Überschrift „Sicher bezahlen“ statt versteckter | Nur Schema-Beschriftungen (Richtung statt links/rechts) | Automatischer Merge passt | niedrig |
| sections/main-cart.liquid | Hinweise unter den Artikeln (`teil: 'fluss'`), Abstände, schmalere Summenspalte 750–989 px | Farbschema -> Einzelfarben, sonst gleich | Automatischer Merge passt; Farbwerte in `cart.json` prüfen | niedrig |
| sections/quick-order-list.liquid | Streichpreis nur bei aktiver Aktion | Zeilenschlüssel für geteilte Rabattzeilen, `price-styles`, Einzelfarbe | Automatischer Merge passt; in keiner Vorlage benutzt | niedrig |
| snippets/header-actions.liquid (Warenkorb) | Skripte Lieferdatum und Beratung, Aufteilung Hinweise/Kasse, Handy-Leiste, Leer-ID, Fokusring am Schließknopf | Komplettes Schubfach samt CSS entfernt, jetzt `snippets/cart-drawer.liquid` | Hier Hersteller-Stand nehmen, **alle** Eingriffe nach `cart-drawer.liquid` umziehen (Anhang B, 1c) | hoch |
| snippets/cart-products.liquid | +481: Gruppen, Maßteppich kompakt, Muster, Paketzeile, Einzelpreis mit Einheit, Artikelzahl, Sperrkasten, leerer Korb | `context: 'drawer'`, Zeilen-ID, Titelzeile mit Hinweis-Tooltip, `<bdi>`, `on:submit`, eigene Stilsnippets, Einblend-Animation | Von Hand (11 Konflikte): Hersteller als Basis, unsere Einsätze zeilenweise; Klassenzeile mit `context`-Bedingung übernehmen; `.cart-drawer`-Selektoren ersetzen | hoch |
| snippets/cart-summary.liquid | Aufteilung in 5 `teil`-Zweige, Versandkarte, „kostenlos“, roter Kaufknopf, einzeilige Handy-Leiste | `<bdi>`, Stilsnippets, `data-skip-node-update` an Rabatt-/Notizfeld, `cart-note.js` nach `scripts.liquid` | Unsere Struktur behalten, Hersteller-Zeilen in die Zweige übertragen; `.cart-drawer__dialog` -> `.theme-drawer__dialog` (U:709) | hoch |
| snippets/cart-bubble.liquid | Artikelzahl statt `cart.item_count` | Farben über eigene Variablen; Zählung unverändert | Beides: Farbteil übernehmen, aber Zeile `assign item_count = cart.item_count` (Z:19) weglassen (Falle 4) | mittel |
| snippets/price.liquid | +414: zentrale Preislogik (€/m², Pakete, 0,01 m², Aktion, UVP, „ab“) | Nur aktiver Zweig ohne `price__regular`/`price__sale`, `<bdi>`, `price-styles` | Unsere Logik und Hüllen behalten, `{% render 'price-styles' %}` und `<bdi>` ergänzen. Preise vorher/nachher je Warenart vergleichen | hoch |
| snippets/tax-info.liquid | Zweig `cart_shipping_details`: MwSt. plus Link zur Versandseite | Neuer äußerer Zweig für Gebühren (`cart.checkout_fees_enabled`) | Unseren Zweig **vor** den Gebührenzweig setzen, Klammern schließen. Bei aktivierten Gebühren fehlte dann deren Hinweis | mittel |
| snippets/quantity-selector.liquid | Sperre (min = max), `max_quantity`, Enter ohne Absenden, Feldname `updates[<Schlüssel>]` | `wrapper_class`, `<bdi>`, Stilsnippet; Feldname bleibt `updates[]` (Z:65) | Automatischer Merge passt in der Datei, bricht aber die neue Kassenwarteschlange (Falle 3) | hoch |
| snippets/quick-add.liquid | Farbnummer-Properties im Kartenformular | Nur nötige Knöpfe; Einzelvarianten über gemeinsames `QuickAddForm` ohne Properties | Hersteller nehmen, Properties-Zeile in den `render_add`-Zweig. Schnellkauf ist aus (`settings_data.json:73`) | niedrig |
| templates/cart.json | Deutsche Texte, „Passend dazu“, Kollektion Bodenleisten, Karussell am Handy | Farbschema-Felder entfernt, Linkstil `button-unstyled` | Unsere Datei behalten, Farbschema-Felder durch die Migration entfernen lassen, Sand/Weiß prüfen | niedrig |

## A: Produktseite, Galerie, SEO

| Datei | Unsere Änderung (Art, Zweck) | Hersteller bis 4.5.1 an diesen Stellen | Zusammenführen | Risiko |
|---|---|---|---|---|
| assets/slideshow.js | Barrierefreiheit: `aria-current` statt `aria-selected`; `#syncSlideFocus` nimmt verdeckten Folien den Tastaturfokus | Ziehen, Schleife und Rechts-nach-links neu; bricht bei 0 sichtbaren Folien vor `aria-hidden` ab; setzt weiter `aria-selected` (Z. 474) | 0 Konflikte. Hersteller-Stand, beide Eingriffe übernehmen (`#updateVisibleSlides`) | mittel |
| assets/media-gallery.js | Weicher Bildwechsel (`tpBildWechsel`, w-585) nach dem Austausch der Galerie | Hört auf `productSelect`, tauscht erst in `event.promise.then`, ignoriert Produktkarten | 1 Konflikt. Hersteller-Stand; unsere vier Zeilen um `this.replaceWith` **im `.then`** neu einsetzen | mittel |
| assets/zoom-dialog.js | `aria-current` an zwei Stellen | Seite wird beim Zoom gesperrt, Schließen über `close`-Ereignis; `aria-selected` bleibt (Z. 175, 284) | 0 Konflikte. Hersteller-Stand, zwei Zeilen ersetzen | niedrig |
| assets/drag-zoom-wrapper.js | Umgestellte Mobil-Abfrage (PR 30); Listener weiterhin nur mobil, einziger Unterschied: `#updateTransform()` läuft auch am Desktop | Nur Import-Pfade | Hersteller-Stand nehmen, Eingriff entfällt | niedrig |
| assets/recently-viewed-products.js | „Zuletzt angesehen“ nur je Besuch (`sessionStorage`), alten Dauereintrag löschen; Inhaberentscheidung (w-083) | Unverändert | Unsere Datei behalten | niedrig |
| blocks/image.liquid | Zwischenbreiten 480/640, `lazy` ab Section 3, Feld `alt`, `aria-label` am Link | Eigenes `aria-label` über `link-label`; Rahmenfarbe | 1 Konflikt, **Falle 6**. Breiten, lazy und `alt` neu einsetzen; nur ein `aria-label`, Hersteller-Name mit unserem Rückfall | mittel |
| blocks/_carousel-content.liquid | Sichtbarer Rand der nächsten Kachel, Pfeile mobil am Bildrand | Farbschema → `background_color`; Klasse entsteht im Kopf-Liquid; neue Hintergrundebene für Pfeile | 1 Konflikt. Hersteller-Stand; unsere Klasse nach dessen `assign slideshow_class` anhängen, Variable und CSS übernehmen | niedrig |
| blocks/swatches.liquid | CSS für `swatch-element` | Nur Bezeichnungen | Hersteller-Stand. `swatch-element` steht in unserem Baum nur in CSS (hier und product-card), Block in keiner Vorlage: Eingriff entfällt | niedrig |
| blocks/_product-details.liquid | Pflichtangabe Preis (`tp-preisangabe`) und EU-Gewährleistung in der Detailspalte | Farbschema → `background_color`, `min-width: 0`, Kopfhöhen-Messung | 0 Konflikte. Hersteller-Stand, beide `render` nach `content_for 'blocks'` prüfen (Rechtspflicht) | mittel |
| blocks/_product-media-gallery.liquid | Einstellung `aspect_ratio_mobile` | Nur Bezeichnungen | 0 Konflikte. Einstellung übernehmen | niedrig |
| blocks/_featured-product-gallery.liquid | `card_index: 0`, damit das Bild sofort lädt | Schnellkauf nur bei verfügbarem Produkt | 0 Konflikte. Übernehmen, solange `card-gallery` unseren Parameter behält | niedrig |
| blocks/product-recommendations.liquid | `closest.product` entfernt (Syntaxfehler-Behebung 01./02.09.); Ladehinweis für Screenreader | `closest.product: product` bleibt; Klassen und Stile korrigiert | 0 Konflikte, **Falle 8**. Hersteller-Stand, nur Ladehinweis neu einsetzen. Block in keiner Vorlage | niedrig |
| blocks/popup-link.liquid | Doppeltes `dialog.js` entfernt | Skript bleibt; `dialog-styles`, Farben, Randabstände | 1 Konflikt. Hersteller-Stand, `dialog-styles` behalten, Skript weglassen (lädt `ziel/snippets/scripts.liquid:156`) | niedrig |
| sections/product-information.liquid | JSON-LD-Ersatz; Kaufleiste umgebaut (volle Breite, Gesamtpreis, Muster-Knopf, Sonderposten); Raster- und Galeriemaße | Kaufleiste weicht der Seitenschublade aus; neue Stil-Snippets; Aufruf mit `product:`, `show_skip_link`; `@theme`-Blöcke | 6 Konflikte, von Hand. Hersteller-Aufrufe und `*-styles` nehmen, unsere Leiste neu einsetzen; Schubladen-Regeln anpassen (**Falle 3**) | hoch |
| sections/product-recommendations.liquid | Gleiche Produktart bevorzugen, keine Auslaufware (w-096), Dubletten, Leerfall ausblenden, Kartenrahmen, richtige `slide_count` | Farbschema → Farbe; `product_view_context`; neue Stil-Snippets | 2 Konflikte. Hersteller-Stand, Auswahllogik neu einsetzen; in `content_for` `card_index` **und** `product_view_context` | mittel |
| sections/featured-product-information.liquid | JSON-LD-Ersatz; lädt Kaufmodule außerhalb der Produktseite | Aufruf mit `product:`, Medien-Stile, Farbe | 0 Konflikte. Beides übernehmen; Zusatzskripte nur nötig, solange `scripts.liquid` sie auf Produktseiten begrenzt | niedrig |
| sections/featured-product.liquid | JSON-LD-Ersatz | Farbe, neue Stil-Snippets | 0 Konflikte. Hersteller-Stand, Zeile 1–3 durch unser Snippet ersetzen | niedrig |
| sections/carousel.liquid | Nadelvlies-Kachel auf Teppichboden-Seiten ausblenden; zwei Einstellungen für `_carousel-content` | Farbschema → `background_color` | 1 Konflikt. Beides behalten, Hersteller-Hintergrund nehmen. In 15 Kategorievorlagen genutzt | niedrig |
| snippets/product-information-content.liquid | Brotkrume samt BreadcrumbList; mobiles Umordnen (Titel über Galerie); enger Kaufbereich; Galerie klebt unter dem Kopf | Parameter `product` statt `product_media_size`; `<product-component>` mit `view-event-payload`; klebende Medien selbst gelöst | 2 Konflikte, von Hand. Hersteller-Markup, Brotkrume davor, mobiles CSS übernehmen; Kleberegeln neu bewerten (**Falle 4**) | hoch |
| snippets/product-media-gallery-content.liquid | Startbild je Farbe, fremde Farben ausblenden, Reihenfolge Maßteppich, Materialfoto, Ladeprioritäten, `aria-current`, Handy-Leiste | Rückfall auf Hauptbild; leere Liste bei `hide_variants`; Symbolprüfung; Höhe zählt Vorschaubilder mit | 2 Konflikte, von Hand. Reihenfolge: unsere Bildwahl, **danach** Hersteller-Rückfall; Pfeile mit `icons_style` | hoch |
| snippets/product-media-gallery-content-styles.liquid | Bild eingepasst mit Innenrand, runde Pfeile, Handy-Leiste, Vorschaubilder | Galerie- und Zoom-Stile aus `base.css` hierher verschoben, neue Höhenregeln | 0 Konflikte. Hersteller-Stand, unser Block bleibt am Ende | mittel |
| snippets/variant-main-picker.liquid | `variant_style` als Parameter, „Rollenbreite“, Breiten sortiert (Issue 3017), Farbpunkt aus Farbregister, Gewählt-Zustand | Fehlende Kombination wird durchgestrichen; neue `data-*`; Feldzähler; CSS ausgelagert nach `variant-picker-styles` | 4 Konflikte, von Hand. Hersteller-Stand; `picker_variant_style` in allen Zweigen, nur **unsere** CSS-Regeln behalten | hoch |
| snippets/product-media.liquid | `fetchpriority` von außen, quadratischer CDN-Zuschnitt | Breiten auf Quellgröße gekürzt, 640 ergänzt; hohe Auflösung nur für Zoom; Priorität leer statt `auto`; CSS ausgelagert | 1 Konflikt. Hersteller-Stand, `assign fetch_priority = fetchpriority`, Zuschnitt-Zweig neu einsetzen | mittel |
| snippets/slideshow.liquid | Bildlaufbereich per Tastatur erreichbar (`tabindex="0"`, Rolle, Name) | Parameter `animate_arrows`; `tabindex="-1"` bleibt (Z. 118) | 0 Konflikte. Eingriff übernehmen | niedrig |
| snippets/slideshow-controls.liquid | `aria-current` (Markup und CSS) | Logische Abstände; `aria-selected` bleibt | 0 Konflikte. Zusammen mit `slideshow.js` übernehmen, nie einzeln | mittel |
| snippets/background-media.liquid | Sofortladen nur bis Section 2 statt 3 | Vorgabe umgedreht: `eager`, erst ab Section 4 `lazy`; auch Videobild | 1 Konflikt. Hersteller-Stand, im Bildzweig Grenze `> 2` (beim Video `> 3` belassen oder angleichen) | niedrig |
| snippets/meta-tags.liquid | Titel, Beschreibung, Canonical, OG-Bild und -Preis, noindex-Regeln, Marke | Nur `viewport-fit=cover`; Meta `view-transition` entfernt | 0 Konflikte. Unseren Stand mit den zwei Hersteller-Zeilen nehmen; Kopf danach per Vergleich prüfen | mittel |
| templates/product.json | Eigene Blöcke (Rechner, H1, Muster, Bewertung …), Galerie-Einstellungen, Kaufleiste an | Farbschema- und `color`-Schlüssel entfernt, Schrift `--font-body`, neuer Block `disclosures` | 5 Konflikte. Unsere Vorlage behalten, entfallene Schlüssel entfernen; `disclosures` bewusst entscheiden. Gilt sinngemäß für alle Produktvorlagen | mittel |

## A: Kategorie, Filter, Suche, Karten

| Datei | Unsere Änderung (Art, Zweck) | Hersteller bis 4.5.1 an diesen Stellen | Zusammenführen | Risiko |
|---|---|---|---|---|
| assets/facets.js (K2) | Fehler beim Nachladen → normale Seite; Fokus nach Morph; Zurück/Vorwärts gleicht Filter ab; Mitwerte (`data-tp-mitwerte`); Preissortierung bei Paketware sperren; doppeltes `sort_by` | Ereignisse `shopify:collection:update`/`search:update` statt `filter:update`; Sortierung rendert nur noch Select ODER Radio; Prefetch bei pointerdown; Preisfeld behält Eingabe | Von Hand: Hersteller-Stand, unsere Helfer neu einsetzen. `updateFiltersByURL` und popstate senden das neue Ereignis (öffentliche Methode in der Klasse, weil `#dispatch…` privat ist) | hoch |
| assets/paginated-list.js (K3) | Vorseite erst nach echtem Hochscrollen; veraltete Antworten verwerfen; fehlende Seite normal öffnen; Scrollausgleich an der ersten Karte | Neue Ereignisse nur aus der eigenen Section; `getScrollTop`/`scrollTo`; `yieldToMainThread` vor pushState; Marken neu beobachten; Karten aus dem Raster statt aus refs | Von Hand: Hersteller-Stand plus unsere vier Eingriffe; nach `yieldToMainThread()` erneut `#isCurrentPageRequest` prüfen. **Seit 22.12. zusätzlich:** Rücksprung zur Karte (`#springeZurKarte`) und `replaceState(history.state, …)` statt `pushState` (Z:209, 262); nur zusammen mit `product-card.js` (S18) | hoch |
| assets/product-card.js (K0, seit 22.12.) | Beim Klick auf eine Karte: Marke `tpRuecksprung` im Verlaufseintrag, Bildlauf-Wiederherstellung aus | Schreibt weiter `replaceState({}, …)` (Z:625) | Läuft zusammen; beide Zeilen prüfen, nur zusammen mit `paginated-list.js` (S18) | mittel (still) |
| assets/predictive-search.js (K1) | Tastaturauswahl barrierefrei (`data-selected`, `aria-activedescendant`), `aria-expanded`, schon offenes Fenster, Typ `article`, Ereignis `tp:suchfenster:treffer` | Eigener `fetch` statt sectionRenderer; 417-Behandlung; Strg+K; sendet `shopify:search:update` je Eingabe | Konflikt nur in den Importen (Hersteller nehmen, er importiert `requestIdleCallback` selbst). Rest läuft zusammen, danach Lupe am Handy prüfen | mittel |
| blocks/filters.liquid (K1) | Preisfilter-Regel, Florhöhen-Navigation, ausgegraute Werte erklärt, Trefferzahl der Suche, Mitwerte-Zählung, `form_url` bei Tags, Umbruch bis 1099 px, 44-px-Ziele | Filterfenster ist `theme-drawer`; Pflichtattribute `data-page-type`, `data-collection-*`, `data-results-count`; Farbschema → Farben; Style-Snippets | Konflikt: beide Blöcke behalten. `--drawer-padding` in `.facets__disabled-hint` auf `--theme-drawer-padding` | mittel |
| blocks/_product-card-gallery.liquid (K3) | Rabattpille nur bei Aktion, UVP-Pille, „Auf Anfrage“/„Verkauft“, Plaketten Auslauf/Restrolle/Empfehlung, Kartenposition fürs Eager-Laden | Badge-Hülle nur noch bei Bedarf; Klassen `color-custom-badge-*`; Zoom-Titel als ein `<h3>`; `shared_form` bei quick-add | Von Hand: unser Badge-Block, `color-custom-badge-sold-out` statt `badge_sold_out_color_scheme`; Zoom-Titel vom Hersteller | mittel |
| blocks/_product-card.liquid (K1) | Eigene Kartenblöcke im Schema, `buy-buttons` entfernt, `block:` an product-card | `product_view_context`; weitere Style-Snippets; Farbe statt Farbschema | Beide Aufrufe vereinen: `block: block, product_view_context: product_view_context`; unsere Schema-Einträge behalten | niedrig |
| blocks/_product-list-button.liquid (K0) | 44-px-Trefferfläche über `link--<id>` | Stilwert `link` heißt `button-unstyled`; neue Farboptionen | Eingriff neu einsetzen mit Selektor `button-unstyled--{{ block.id }}` | mittel (still) |
| blocks/_search-input.liquid (K2) | Suchtypen inkl. Seiten/Artikel; Löschknopf 44 px; Platz im Feld | Farbschema entfällt, eigener Eingabestil, logische Ränder | Hersteller-Stand, unsere `type`-Werte und 44-px-Regeln neu einsetzen (`padding-inline-end`) | niedrig |
| blocks/_hotspot-product.liquid (K1) | Kaufskripte außerhalb der Produktseite laden | quick-add immer gerendert, auch ausverkauft (hidden) | Hersteller-Stand; Abschnitt wird in keiner Vorlage genutzt. Skriptzeilen nur, falls er je genutzt wird | niedrig |
| sections/product-list.liquid (K3; Schema: Hersteller **plus** unsere `tp_`-Einstellungen) | „Passend dazu“ nach Warenkorbinhalt, je Linie ein Dekor, nur Angebote/Vorlage, leer ausblenden, Nachladen bei `cart:update` | Farbschema → Farbe, `product_view_context`, Stilwert `button-unstyled` | Von Hand: unsere Logik behalten, Kopf/Schema/Presets vom Hersteller; Ereignis umstellen (Fallen 2) | hoch |
| sections/search-results.liquid (K2) | Trefferarten getrennt, feste Ziele/Themen, ehrlicher Leerzustand, kein Katalog-Dump | Nur Farbe, `collection-wrapper-styles`, `product_view_context: 'search'` | Unser Stand; beide Konfliktstellen vereinen (`card_index` UND `product_view_context`) | niedrig |
| sections/search-header.liquid (K0) | h1, Suchbegriff statt zweitem Suchfeld, Containerbreite | Farbe statt Farbschema, Optionsnamen | Läuft zusammen | niedrig |
| sections/main-collection.liquid (K2) | Preisangabe, Größengruppen, Restrollen ohne Kettel-Karte, Musterkasten im Raster, Sprunglink, ItemList, Rasterbreite | Alles in `<collection-component>` eingerückt; Farbe; `product_view_context` | Von Hand: unser Inhalt in die neue Hülle, Kopf und Schema vom Hersteller | mittel |
| sections/predictive-search.liquid (K1) | Treffer aus `tp-suche-ergebnisse`, Zweig „Zuletzt angesehen“ bleibt Horizon | Zwei Style-Snippets am Anfang | Unser Stand plus `pills-styles` und `predictive-search-styles` | niedrig |
| sections/section-rendering-product-card.liquid (K0) | Nur eine Leerzeile | `view-event-payload` | Hersteller-Stand nehmen | keins |
| sections/product-hotspots.liquid (K1) | CSS nach `assets/product-hotspots.css` verschoben (#478, Performance), inhaltlich unverändert | CSS und Badge überarbeitet, Tippen am Handy repariert | Hersteller-Stand, CSS-Datei löschen (ungenutzt) | niedrig |
| sections/layered-slideshow.liquid (K1) | CSS nach `assets/layered-slideshow.css` verschoben (#478), inhaltlich unverändert | Fokus in Folien repariert, RTL | Hersteller-Stand, CSS-Datei löschen (ungenutzt) | niedrig |
| snippets/product-card.liquid (K4) | Karten-CSS, Variante nach Suchfarbe/Raumbild/Kettelbild, sauberer Kartenlink, Fokusrahmen | Link immer `product.url`; `aria-label` statt verstecktem Text; CSS nach `product-card-styles`; Ereignisdaten je Karte | Von Hand: Hersteller-Gerüst, unsere Variantenwahl, `tp_kartenlink` und CSS-Block einsetzen, zusätzlich `product-card-styles` rendern | hoch |
| snippets/card-gallery.liquid (K3) | Bildwahl wie oben, quadratischer Rahmen, nur erste Reihe eager, kleinere Bildstufen, versteckte Variantenbilder nicht rendern | Umgebaut: ein Bild ohne Slideshow, Link außen, Pfeile nur bei sichtbaren Folien, `product-title` entfällt | Von Hand auf Hersteller-Stand; Ein-Bild-Zweig muss unser gewähltes Bild, `card_image_widths` und `crop_square` bekommen | hoch |
| snippets/list-filter.liquid (K3) | Rollenbreite/Mindestmenge, Wertgruppen, Sortierfolge, Farbnamen, eindeutige IDs, gesperrte Werte lesbar | `color-custom-popover`, `.facets__bubble`/`.show-more` hierher verschoben, Häkchen als `::before`, Prefetch bei pointerdown | Von Hand: beide CSS-Teile behalten, `.icon-checkmark`-Regel vom Hersteller, unsere Panel-ID mit `color-custom-popover` | mittel |
| snippets/sorting.liquid (K3) | Preissortierung sperren, „Empfohlen“, gewählte Sortierung sichtbar, eindeutige IDs | Select oder Aufklappliste (`data-sort-control`); Häkchen ohne SVG | Hersteller-Stand, darin `tp_sort_options`, Namen, Suffix-IDs, `data-tp-*` und `hidden` neu einsetzen | mittel |
| snippets/product-grid.liquid (K1) | Leerzustände, h2, `tp-kartenraster`, zwei Spalten am Tablet | Raster-CSS aus base.css hierher; Farbe; Kartenstile im Leerzustand | Unsere Leerzustände behalten, die vier Style-Renders davor für alle Zweige | niedrig |
| snippets/filter-remove-buttons.liquid (K0) | Wertgruppen als ein Chip, Rollenbreite in cm, „Alle löschen“ sichtbar | `<bdi>` um Preise | Läuft zusammen | niedrig |
| snippets/price-filter.liquid (K0) | Einheitshinweis, eindeutige ID | `<bdi>`, `color-custom-popover`, RTL | Läuft zusammen | niedrig |
| snippets/search-modal.liquid (K1) | Skript spät laden, Horizon-Fußknopf aus, Fokusrahmen | Drei Style-Snippets, `aria-keyshortcuts`, `input.search-input` | Unser `tp-skript-spaet` plus die drei Style-Renders | niedrig |
| snippets/predictive-search-styles.liquid (K0) | `data-selected`, Löschknopf nicht schrumpfen | RTL, `.predictive-search-results__inner` hierher | Läuft zusammen; gehört zum JS-Eingriff | niedrig |
| snippets/predictive-search-empty-state.liquid | Teppichboden statt alphabetisch erster Produkte | Unverändert | Unser Stand | keins |
| snippets/predictive-search-products-list.liquid (K0) | Überschriftenebene 3 | `product_view_context` | Läuft zusammen | keins |
| snippets/predictive-search-resource-carousel.liquid (K0) | Überschriftenebene 3 | `product_view_context` | Läuft zusammen | keins |
| snippets/resource-card.liquid (K1) | Gekürzter Titel, Rollenbreite | Immer Hülle `product-component` bzw. `product-card-link` mit Ereignisdaten | Hersteller-Öffnungstag, unsere zwei `capture`-Zeilen davor | niedrig |
| snippets/resource-image.liquid (K2) | Immer lazy | Parameter `loading` (Vorgabe eager), genauere `sizes` | Hersteller-Stand; Vorgabe auf `lazy` setzen, falls weiter gewünscht (ein Wort) | niedrig |
| snippets/overflow-list.liquid (K0) | `role="presentation"` an der Liste | Attribut `more-shows-count` | Läuft zusammen | keins |
| templates/collection.json (K3) | Eigene Blöcke (Text, Unterkategorien, Kartenblöcke), vertikaler Filter, große Karten, Beschreibung unten | Farbschemata und `color` entfallen, Schriftwert `--font-body--family` | Unser Stand; nur Farb- und Schriftwerte umstellen. Gilt sinngemäß für alle 39 Kollektionsvorlagen (37 mit `color_scheme`) | mittel |
| templates/search.json (K3) | Eigene Kartenblöcke, Farbnamen, Abstände | wie oben | Unser Stand, Werte umstellen | niedrig |
| templates/list-collections.json (K2) | Deutsche Überschrift | wie oben, Randfelder umsortiert | Hersteller-Stand, Überschrift „Unser Sortiment“ | niedrig |
| templates/index.json (K3) | Vollständig eigene Startseite | Nur Musterinhalt geändert | Unser Stand; `color_scheme` (30 Zeilen) und sechsmal `"style_class": "link"` umstellen | mittel |

## A: Kopf, Fuß, Grundgerüst, Vorlagen, Sprachen

| Datei | Unsere Änderung (Art, Zweck) | Hersteller bis 4.5.1 an diesen Stellen | Zusammenführen | Risiko |
|---|---|---|---|---|
| assets/base.css | `scroll-behavior: smooth` entfernt; Handy-Abstände Produktraster; Rechtstexte ohne Querscrollen; Mengenfeld mind. 24 px; `.pd-card`-Beschreibungskarten | Rund 2650 Zeilen in `*-styles`-Snippets verlegt; Raster jetzt `ziel:snippets/product-grid.liquid:189`, Mengenfeld `quantity-selector-styles` mit `min-width: 3ch` | Hersteller-Stand; `.pd-card` und Rechtstext-Regeln in eigene CSS-Datei; `smooth` steht zweimal (`ziel:…base.css:25,58`), beide prüfen; Raster-Abstände in `tp-kartenraster` | hoch |
| assets/header-menu.js | Bilder erst bei erster Absicht; Esc schließt und setzt Fokus, Sperre gegen Wiederöffnen | Eigenes Esc mit Fokusrückgabe, `toggle`, Aufklapp-Knopf, `inert`, ResizeObserver; 3 Konflikte | Hersteller-Stand; Bildaufschub (`#revealImages`, `data-images-revealed`) neu einsetzen; Esc-Code ganz weglassen. **Seit 22.12. zusätzlich neu einsetzen:** Sperre gegen das aufklappende Menü nach einem Klick im Cookie-Hinweis (`#bannerSperre`, Issue 3367) | hoch |
| assets/header-drawer.js | Esc auf geschlossener Kategoriezeile schließt das ganze Menü, Fokus auf Menüknopf | unverändert | Unseren Stand behalten | niedrig |
| assets/icon-menu.svg | Drei Striche, 24 px statt zwei, 14 px | unverändert; neu daneben `icon-close-menu.svg` | Unseren Stand behalten; Größe gegen neues Schließen-Symbol ansehen | niedrig |
| blocks/_header-menu.liquid | Bildkacheln, saisonale Punkte, eigene Untermenüs (Linoleum, Kontakt), Schublade bis 1099 px, `tp-nav.css`, spätes Skript, Unterzeilen | Link plus Aufklapp-Knopf in `.menu-list__trigger`, `inert`, `aria-haspopup` nur noch am „Mehr“-Knopf, Farben statt Schema; 6 Konflikte | Von Hand auf Hersteller-Stand; `tp_has_submenu` an ALLEN drei `link.links != blank`-Stellen; 1100 px; `tp_kurztexte` zusätzlich zu `drawer_divider_color` | hoch |
| blocks/_header-logo.liquid | Handy-Logo mind. 42 px, Markenname mit Leerzeichen | Klasse `header-logo__image-container` entfällt, `*_inverse_logo` statt Schema | Läuft konfliktfrei zusammen; Folge in `tp-nav.css:1058` nachziehen (Falle 4) | mittel |
| blocks/_featured-blog-posts-title.liquid | Nur eine Leerzeile | Farbauswahl (Text/Überschrift/Link) entfällt | Hersteller-Stand nehmen | keins |
| blocks/contact-form.liquid | `data-tp-lead-success` für die Anfragen-Messung | Farb-/Eingabefeld-Einstellungen, Erfolg auch bei leerer Formular-ID, keine Vorbelegung mit Kundendaten | Hersteller-Stand plus ein Attribut (konfliktfrei). Der Block steht in keiner unserer JSON-Dateien; die Kontaktseite nutzt `unser:sections/contact-form.liquid` | niedrig |
| sections/header.liquid | Kacheln, Suchfeld in oberer Zeile, LocalBusiness/WebSite-Daten, h1 der Startseite entfernt, Menü ab 1100 px, Schublade am Desktop erst bei Absicht, `tp-mega-menu.css` | Farben je Zeile, `!important`-Hintergrund, frühes `data-menu-style`-Skript, Kopf-Layout neu | 0 Konflikte, trotzdem von Hand gegenlesen (Fallen 3, 5, 10) | hoch |
| sections/footer.liquid | Kein `content-visibility`, Inhaltsraster ab 1100 px, Zahlungszeichen einzeilig, eigene Blöcke | `background_color` mit Standard Vordergrund (schwarz) | Konfliktfrei; Farbe in `footer-group.json` ausdrücklich setzen (Falle 1) | hoch |
| sections/main-404.liquid | Auswege-Baustein, Produktliste im Inhaltsraster | Hintergrundfarbe statt Schema | Konfliktfrei, Eingriff bleibt | niedrig |
| sections/header-group.json | Topbar, Suchzeile, 50 Bildkacheln, Menü in unterer Zeile | Schema-Felder weg, `divider_color`; Ankündigungsleiste | Unseren Stand; alle `color_scheme*`, `home/product/collection_color_scheme` streichen; `divider_color` setzen; Ankündigungsleiste nicht übernehmen | mittel |
| sections/footer-group.json | Eigener Fuß (Links, Newsletter, Zahlung), CTA, Kontaktleiste | Musterinhalt, Farbe `color1` | Unseren Stand; `color_scheme` durch `background_color` ersetzen | hoch |
| snippets/header-actions.liquid | Merkliste im Kopf; Lieferdatum-/Beratungsskripte; Warenkorb-Schublade umgebaut | Schublade ganz ausgelagert nach `ziel:snippets/cart-drawer.liquid`; hier nur Knopf `#cart-drawer/toggle` | Hersteller-Stand; Merkliste und zwei Skripte hier neu einsetzen; Schubladen-Eingriffe nach `cart-drawer.liquid` (Warenkorb-Teil) | hoch |
| snippets/header-drawer.liquid | Horizon-Schleifen durch `tp-drawer-nav` ersetzt, Vorab-Liste, „Menü“-Beschriftung | Zurück-/Titelzeile, neues Schließen-Symbol, Sicherheitsabstände, Trennlinienfarbe | Hersteller-Stand; im Konfliktblock (`m:122–608`) unseren `nav`-Inhalt nehmen, Kopf/Fuß vom Hersteller | mittel |
| snippets/header-row.liquid | Suchfeld als Element der oberen Zeile | unverändert | Unseren Stand behalten | niedrig |
| snippets/mega-menu-list.liquid | Karten mit Bild/Kurztext, fünf eigene Menüarten, Spaltenzahl | Punkte ohne Kollektionsbild stapeln sich in einer Spalte; Klassen statt Inline-Spalten | Unseren Kartenteil nehmen und `link_image` aus `tp-menu-bild` füllen oder Stapel-Logik entfernen (Falle 6) | hoch |
| snippets/link-featured-image.liquid | Kleinere Bildstufen (480 px), Parameter `widths`, niedrige Priorität | Umweg über erstes Produktbild entfällt, Leerprüfung beim Katalog | Hersteller-Aufbau, unsere Bildstufen an den verbleibenden drei Stellen | niedrig |
| snippets/scripts.liquid | Produktmodule nur wo nötig, Spätladen, Merkliste, Importmap `tp-cart-artikelzahl` | Importmap +7/−2, neue Ereignis-Skripte, `quick-add` bedingt, Popover-Ersatz nur bei Bedarf; 5 Konflikte | Hersteller-Stand; Importmap-Eintrag, `tp-spaet-laden`, Bedingungen und `tp-merkliste` neu; Popover-Zeile weglassen | hoch |
| snippets/theme-styles-variables.liquid | Schriftschnitte auf Produktseiten spät, Ersatzschrift „TP Inter Ersatz“, weichere Bewegungskurve | Überschriftfarben und viele Variablen entfernt, `contrast-override` für Popover, Schublade, Badges; 2 Konflikte | Hersteller-Stand; Schriftteil, Ersatzschrift, Kurve und Spät-Block (Konflikt 2: BEIDE Seiten) einsetzen | mittel |
| snippets/fonts.liquid | Doppelte Vorladungen vermieden, Produktseite nur Fließtext | Datei entfällt; seit 4.3.0 keine Schrift-Vorladung mehr (Versionshinweis 4.3.0) | Löschen, auch Aufruf | niedrig |
| snippets/color-schemes.liquid | Keine | Entfällt, Ersatz `color-palette.liquid` | Löschen; Aufruf in `theme.liquid` ersetzen | hoch (Farben) |
| layout/theme.liquid | Hostsperre, Favicon, FAQ-Daten, sechs eigene Kopf-Bausteine, Brotkrumen, „Zuletzt angesehen“, Skripte am Ende, `tabindex` | Hülle `.page-wrapper`, Schubladen außerhalb, Kopfhöhe nur bei Bedarf gemessen, `color-palette`; 4 Konflikte | Von Hand auf Hersteller-Stand; `main`/`footer` des Herstellers behalten und unsere drei Einbauten dort hineinsetzen (Falle 8) | hoch |
| layout/password.liquid | Keine | `fonts`/`color-schemes` weg, `color-palette`, `view-transition-opt-in` | Hersteller-Stand | niedrig |
| config/settings_schema.json | Sieben eigene Gruppen („TP …“, 46 Felder), Standard Schnellkauf-Knöpfe aus | 12 Felder weg, 31 neue; keine Namenskollision | Konfliktfrei; Hersteller-Stand plus unsere Gruppen | niedrig |
| config/settings_data.json | Unsere Werte, sieben Schemata | `color_palette` statt Schemata | Per Skript aus der tagesaktuellen Live-Datei, Farben nach Anhang C; Datei wird beim Deploy NICHT übertragen (Falle 2) | hoch |
| locales/de.json | 905 eigene Schlüssel, 34 umformulierte (Sie-Form, „Inkl. MwSt.“) | 33 neue, 10 geänderte, 1 weg; 3 Konflikte | Unsere Texte plus neue Schlüssel; neue auf Sie/„MwSt.“ prüfen (Falle 9) | mittel |
| locales/de.schema.json | Nur Kopfkommentar | 62 neu, 38 weg | Hersteller-Stand; eigene Sektionen nutzen `t:settings.color_scheme` nur bis zur Umstellung | niedrig |
| locales/en.default.json | Eigene Texte (Größenhilfe, Produktberatung, Rollenhinweise, Steuerhinweis) | Neue Schlüssel | Konfliktfrei | niedrig |
| locales/en.default.schema.json | Keine | 76/47 Zeilen | Hersteller-Stand | keins |
| locales cs, ja, ko, lt, nb, pl, ru, sv, zh-CN (je 1 Konflikt; de siehe oben = zehnte) | Gleiche eigene Texte wie en.default | Übersetzung von `seller_note` direkt neben unserem `cart_tax_notice` geändert (Stichprobe cs) | `cart_tax_notice` behalten, `seller_note` vom Hersteller | niedrig |
| templates/page.contact.json | Eigene Sektion `contact-form`, Vertrauensblock | Schema-/Farbfelder weg, Schriftwert korrigiert | Unseren Stand; `color`, `color_scheme` streichen, `--font-primary` → `--font-body` | niedrig |
| templates/404.json | Deutsche Texte, Abstände, Kollektion Teppichboden | wie oben | Unseren Stand, gleiche Bereinigung | niedrig |
| templates/password.json | Deutsche Texte | wie oben, Rahmenfelder weg | Unseren Stand, gleiche Bereinigung | niedrig |
| templates/page.json | Nur Formatierung | Farb-/Schriftfelder | Hersteller-Stand | keins |
| templates/article.json | Bildblock `image` statt `_blog-post-featured-image` | Blöcke nicht mehr `static`, dafür `block_order` | Hersteller-Stand (Falle 7) | hoch |
| templates/blog.json | Nur Formatierung | Farb-/Schriftfelder | Hersteller-Stand | keins |

# Anhang B: Fallen und Kopplungen je Bereich

## B: Warenkorb, Preis, Kaufweg

### Fallen

1. **product-form.js: 0 Konflikte, Modul tot.** M:608 ruft `this.#fetchAndUpdateCartQuantity()`, das es in 4.5.1 nicht gibt. Ein nicht deklariertes privates Feld ist ein Syntaxfehler für die ganze Datei (`node --check`: „Private field … must be declared“). Kein Standard-Kaufknopf funktioniert dann per Skript.
2. **Kasse gesperrt nach dem Entfernen eines Maßteppichs.** Bleibt das Attribut „Zuschnitt <Gruppe>“ stehen, sperrt U:tp-cart-gruppe.liquid:137–152 den Korb. Aufgehoben wird das heute über `cart:update` (tp-zuschnitt-abgleich.js:114), das der Kern nicht mehr sendet. Wer nur den Ereignisnamen tauscht, liest `/cart.js` **vor** der Änderung, weil das Ereignis beim Start kommt: erst `event.promise` abwarten.
3. **Mehrere Mengen geändert, dann „Zur Kasse“.** Z:component-cart-items.js:460 zählt offene Eingaben über `input[name="updates[]"]`. Unsere Felder heißen `updates[<Schlüssel>]` (U:quantity-selector.liquid:93), die Zählung ist immer 0 und die Schutzregel „ab zwei Änderungen sofort absenden“ greift nie. Abhilfe: `input[name^="updates["]`.
4. **Artikelzahl zeigt wieder die Menge in 0,01 m².** (a) `#reconcileHistoryCart` (Z:cart-icon.js:171) läuft konfliktfrei ein und setzt nach „Zurück“ `item_count`. (b) `cart-drawer.liquid` ist eine neue Datei ohne Konflikt und zeigt `cart.item_count`. (c) Übernimmt man in `cart-bubble.liquid` beide Konfliktseiten, überschreibt Z:19 unsere Zahl wieder.
5. **Kaufleiste am Desktop (ab 990 px).** Dort rollt `.page-wrapper`, nicht mehr das Fenster (Z:assets/base.css:28–55, scroll-container.js). `window.scrollY > 120` (M:845) ist immer falsch, und `window.addEventListener('scroll')` (M:146) feuert nicht. Beides bleibt ohne Konfliktmarke stehen. Neu: `getScrollTop()` und den Scroll-Container aus `@theme/scroll-container`.
6. **Kaufleiste: Bestätigung.** M:998 und M:1004 vergleichen mit `ThemeEvents.cartUpdate` (jetzt `undefined`) und liegen neben `StandardEvents`. Die Bedingung `success` wird nie wahr, die „Hinzugefügt“-Animation bleibt aus.
7. **Haftende Kasse rutscht unter den Kopf.** `body:has(> #header-group …) .tp-cart-kasse` (M:_cart-summary:181) greift nicht mehr, weil `#header-group` in `.page-wrapper` liegt (Z:layout/theme.liquid:39–42). Neu: `#header-group:has(> .header-section > header-component[sticky]) ~ * .tp-cart-kasse`. Dasselbe Muster steht in U:snippets/section.liquid:82 und U:sections/hero.liquid:548 (andere Bereiche).
8. **Filialbestand erscheint von selbst.** `show_physical_stores` ist standardmäßig `true` (Z:buy-buttons.liquid:482) und zeigt den Abholblock auch bei `show_pickup_availability: false` (Z:259). Keine unserer 15 Vorlagen mit Kaufblock kennt die Einstellung. Sobald ein Standort als Ladengeschäft mit Bestand gilt, steht dort eine Verfügbarkeitszusage.
9. **Fokus nach dem Schließen.** `theme-drawer:close` kommt **vor** `panel.close()` (Z:theme-drawer.js:544 und 557), das alte `dialog:close` danach (U:dialog.js:99–102). Unter 990 px ist das Fenster dann noch modal, `cta.focus()` greift nicht. Besser das native `close` des `<dialog>` abwarten und prüfen, dass `isOpen` falsch ist.
10. **Rabatt-Messung zählt Fehler als Erfolg.** Das Promise von `shopify:cart:discount-update` erfüllt sich auch bei ungültigem Code (Z:cart-discount.js:185–196). Erfolg deshalb nicht aus „erfüllt“ ableiten, sondern aus dem Fehlerfeld.
11. **Rabattcode im Schubfach.** Unser Aufruf `cart-summary, section_id: section.id` wird im neuen Snippet aus dem Layout gerendert, dort gibt es keine Section. `data-section-id` wäre leer. Fest `'cart-drawer-section'` eintragen; Rabattfeld ist eingeschaltet (`settings_data.json:63`).
12. **Fenster schließt und öffnet beim Nachkauf.** Ab 990 px bleibt die Seite neben dem Schubfach bedienbar; ein Klick außerhalb schließt es, außer auf `ADD_TO_CART_SELECTOR` (Z:cart-drawer.js:10). Unsere Rechnerknöpfe fehlen dort.
13. **Kassensperre geht beim Neuzeichnen verloren.** 4.5.1 zeichnet auf mehr Wegen neu (Notiz, bfcache, fehlende sections, Z:85, 110, 134, 210). Wird die Sperre nur an unseren vier alten Stellen gesetzt, ist der Knopf danach wieder frei; es bleibt nur die CSS-Sperre (`pointer-events`), die Tastatur nicht aufhält.
14. **Falsches Raster auf der Warenkorbseite.** Die Klasse `cart-items__table-row--full-width-variants` gilt in 4.5.1 ohne Vorsatz `.cart-drawer`. Übernimmt man unsere Klassenzeile, bekommt auch die Warenkorbseite das Schubfach-Raster.

### Kopplungen

#### 1a. Artikelzahl im Kopf

- Unsere Regel: Jede Warenkorbzeile zählt 1, „Zu Teppich“-Zeilen der Gruppe nicht (U:assets/tp-cart-artikelzahl.js, U:snippets/tp-cart-artikelzahl.liquid). 4.5.1 zeigt überall die Mengensumme, bei 10 m² also 1000 (in der Blase wegen `limit: 100` leer).
- Stellen in 4.5.1, die umgestellt werden müssen: `cart-icon.js:72` und `:171`, `header-actions.js:57`, `cart-bubble.liquid:19,36,37`, `cart-products.liquid:81`, **neu** `cart-drawer.liquid:83–93` (Plakette neben „Warenkorb“ und Vorlesetext).
- `artikelzahlFuer(event)` liest `event.detail.resource.items` und `event.detail.data.sections`. In 4.5.1 stehen dieselben Daten im aufgelösten Ergebnis unter `detail.items` und `detail.sections`. Ohne Anpassung fällt die Funktion immer auf den Nachladeweg zurück, beim Start des Ereignisses sogar mit dem Stand **vor** der Änderung.
- Umbau: Funktion bekommt das aufgelöste Ergebnis (`{cart, detail}`); `detail.items` genügt für `artikelzahlAusZeilen`. In `#reconcileHistoryCart` `artikelzahlAusZeilen(cart.items)` statt `item_count`.
- Importmap: `@theme/tp-cart-artikelzahl` (U:snippets/scripts.liquid:57) muss in die neue Importmap, sonst laden `cart-icon.js` und `header-actions.js` nicht.

#### 1b. Eigene Skripte am Kern-Warenkorb

| Stelle | Heute | In 4.5.1 |
|---|---|---|
| tp-einfass-konfigurator.js:1992–2013, tp-laengen-zuschnitt.js:737–742, tp-rollware-rechner.js:1966–1995 | senden `cart:update`, dann `drawer.open()` | Kern hört nicht mehr zu: Blase und Inhalt bleiben alt. `typeof drawer.open === 'function'` ist falsch, das Fenster bleibt **still zu**, ohne Fehler |
| blocks/paket-auswahl.liquid:1198–1215 | wie oben, sonst Weiterleitung | Rückfall greift immer: Kunde landet nach jedem Paketkauf auf `/cart` |
| tp-unterlage-vorschlag.js:205 | `cart:update`, Fenster öffnet über auto-open | Artikel liegt im Korb, sichtbar passiert außer dem Knopftext nichts |
| tp-zuschnitt-abgleich.js:114 | gleicht nach jeder Kern-Änderung ab | läuft nur noch beim Laden der Seite (Falle 2) |
| tp-zuschnitt-abgleich.js:98 | `neuZeichnen` per `cart:update` | Kern rendert nicht neu, die Sperre bleibt trotz erfolgreichem Abgleich stehen |
| tp-laengen-zuschnitt.js:788 | Sperrgut-Zuschlag nach Korbänderung neu lesen (300 ms) | feuert nicht; Zuschlagsanzeige kann veralten |
| tp-muster-grenze.js:50 | Vinyl-Muster höchstens 2 | feuert nicht; Knopf schaltet erst beim Neuladen um. Die Grenze selbst setzt laut Kopfkommentar der Konfigurator durch |
| tp-warenkorb-abschnitte.js:19 | `cart-items-component[data-section-id]`, `?sections=` | **funktioniert weiter**: ID ist jetzt `cart-drawer-section`, dafür gibt es eine echte Section |
| `dialog:close` am Schubfach (einfass:126/2003, laengen:308, rollware:1984) | Fokus zurück auf den Kaufknopf | Ereignis kommt nicht mehr; einfacher Tausch reicht nicht (Falle 9) |
| tp-funnel-events.liquid:273 | Zubehör-Kauf über `cart:update`, `sourceId` = Variante | Ereignis weg; `sourceId` ist jetzt die Formular-ID (Z:product-form.js:582), Variante steht in `event.lines[0].merchandiseId` (als GID) |
| tp-funnel-events.liquid:314 | `dialog:open` am `cart-drawer-component` | nie; neu `theme-drawer:open` mit `event.target.id === 'cart-drawer'` (steigt auf) |
| tp-funnel-events.liquid:326 | `closest('cart-drawer-component')` | funktioniert weiter |
| tp-funnel-events.liquid:336 | `discount:update` = Erfolg | weg; neu `shopify:cart:discount-update` (Falle 10) |

**Vorschlag:** eine kleine Brücke (ein Modul), die alle fünf Rechner aufrufen: Abgleich und Abschnitte holen, dann **einmal** `CartLinesUpdateEvent` mit `action: 'add'` und schon erfülltem Promise `{cart, detail: {items, sections, source, itemCount, didError: false}}` senden. Auto-Öffnen, Blase, Ansage und Inhalt macht dann der Kern. Der Zuschnitt-Abgleich sendet `action: 'update'` und öffnet damit von selbst kein Fenster (Z:cart-drawer.js:124). Die Rechner sind klassische Skripte und müssen die Brücke dynamisch laden oder über `window` erreichen.

#### 1c. Neuer Ort des Warenkorb-Markups

4.5.1 rendert das Schubfach in `snippets/cart-drawer.liquid`, eingebunden in `layout/theme.liquid:153` und für Nachladungen über `sections/cart-drawer-section.liquid`. Dorthin müssen umziehen:

1. `tp-lieferdatum.js` und `tp-cart-beratung.js`, **außerhalb** von `<theme-drawer>` (nachgeladene Script-Tags laufen nicht).
2. `div.tp-cart-hinweise` mit `teil: 'hinweise'` und `teil: 'zahlung'` nach `cart-products`; dabei `context: 'drawer'` mitgeben.
3. `.tp-drawer-kasse` mit `teil: 'kasse'`, danach `teil: 'schnellkauf'` in `.cart-drawer__summary`.
4. Artikelzahl in der Plakette (Z:83–93).
5. CSS aus U:header-actions.liquid:474–541, `.cart-drawer__dialog` -> `.theme-drawer__dialog`.
6. Handy-Korrektur am Schließknopf gegen `.theme-drawer__close-button` prüfen.

Unverändert bleiben `_cart-summary`, `main-cart`, `cart-summary` als Aufrufstellen der Warenkorbseite.

#### 1d. Tote oder geänderte Selektoren

| Selektor bei uns | Folge |
|---|---|
| `.cart-drawer__dialog …` (cart-summary.liquid:709; header-actions.liquid, Regel zu `cart-summary-sticky`) | Klasse gibt es nicht mehr: Verlauf über der Summe kommt zurück, Notregel für niedrige Bildschirme wirkungslos |
| `.cart-drawer …` (cart-products.liquid:760, 799, 1091) | Klasse weg; Hersteller nutzt `.cart-items__wrapper--drawer-empty` bzw. die Zeilenklasse ohne Vorsatz |
| `.header .cart-drawer` (tp-nav.css:1357) | tot, entfällt: der Korbknopf steckt nicht mehr im Schubfach |
| `.cart-drawer__items`, `__content`, `__summary` | bestehen weiter |
| `.price__sale .price-item--sale` (tp-gestaltung.liquid:330, tp-suche-ergebnisse.liquid:539, tp-rabatt-badge-styles.liquid:26) | funktionieren nur, solange `price.liquid` **unsere** Hüllen ausgibt |
| `theme-editor.js:262` (`cart-drawer-component`) | nur Editor; Hersteller-Stand nehmen |

### Eingriffe, die entfallen könnten

- `section-renderer.js`: `await morphSection` hat der Hersteller.
- `cart-drawer.js`: Scrollsprung-Schutz. 4.5.1 schreibt keinen Verlaufseintrag mehr und stellt die Position selbst wieder her (Z:theme-drawer.js:541 ff., Versionshinweis 4.1.5).
- `cart-drawer.js`: Ausnahme für `tp-zuschnitt-abgleich`, wenn der Abgleich `action: 'update'` sendet.
- `cart-drawer.js`: „nie auf aus setzen“ beim leeren Korb. Der Kern öffnet einen leeren Korb erst nach der Antwort und misst danach neu (Z:120–160). Am Handy nachstellen, bevor der Eingriff wegfällt.
- `component-cart-items.js`: Neuladen bei 422 ohne sections (Issue 3249). Der Hersteller zeichnet neu (Z:375–395).
- `header-actions.liquid`: ID-Ersatz im Leer-Template und Tablet-Korrektur in `tp-nav.css:1357`.
- `product-form.js`: Rettung bei verbrauchtem Antwortkörper. Nur behalten, wenn eine Preis-App das heute noch auslöst.
- `product-form.js` und `variant-picker.js`: gemerkter Kaufklick beim Variantenwechsel (Kommentare „TP:“). Nur weglassen, wenn `qa/tests/kauf-waehrend-variantenwechsel.test.mjs` auch mit dem Hersteller-Stand grün ist.
- `tp-kauf-warten.js`: dasselbe für Läufer, Matte und Teppichfliesen. Hört auf `variant:selected`, `variant:update` und `tp:variante-ladefehler`; nach der Migration alle drei gemeinsam auf die neuen Ereignisse umstellen. Bliebe nur `variant:selected` übrig, würde dort nicht mehr verkauft. Test: `qa/tests/kauf-eigene-wege-variantenwechsel.test.mjs`.
- Teilweise: Laufzähler in `cart-icon.js` (Hersteller hat `#cartRenderRevision`).

## B: Produktseite, Galerie, SEO

### Fallen

1. **`variant:update` verstummt ohne Fehler.** Kein Kern-Skript in 4.5.1 sendet das Ereignis (nur noch Kommentare in `ziel/assets/product-card.js:253`, `sticky-add-to-cart.js:189`). Unsere Leser sind eigene Dateien, erzeugen also keinen Konflikt. Schwerste Folge: `unser/blocks/paket-auswahl.liquid:1400` stellt `variantId` und Paketpreis nicht mehr um; `variantId` geht in den Warenkorb (Z. 1162), der Kunde bekäme die vorige Variante. Einzelheiten unten unter (b).
2. **Reines Umbenennen des Ereignisses hilft nicht.** `shopify:product:select` kommt vor dem Abruf (`ziel/assets/variant-picker.js:324`) und trägt dann nur `{optionValueId, variantId, connectedProductUrl}`. `detail.resource` und `detail.data.html` sind leer, die Leser brechen still ab.
3. **Kaufleiste rutscht bei offener Seitenschublade nach links.** Die Regeln `.page-wrapper--drawer-open .sticky-add-to-cart__bar { max-width …; translate: -0.5 × Schublade }` kommen ab 990 px konfliktfrei herein (`m/sections__product-information.liquid:402-405`). Sie setzen eine mittig schwebende Leiste voraus; unsere liegt mit `inset: auto 0 0` links an. Verschiebung streichen, stattdessen rechts um die Schubladenbreite einrücken.
4. **Hauptbild wird doppelt verkleinert.** 4.5.1 zieht Vorschaubilder und Innenabstand jetzt selbst ab (`--constrained-gallery-extra-height`, `ziel/snippets/product-media-container-styles.liquid:27`; Bedingung `product-media-gallery-content.liquid:210`). Unsere Zuschläge von 120 px (`unser/snippets/product-information-content.liquid:681`) und 200 px mit `!important` (`unser/sections/product-information.liquid:303`) enthalten den Platz schon. Betrifft Vorlagen mit `constrain_to_viewport` und Vorschaubildern, z. B. product, rolle, planken, fliese, einfassung.
5. **Galeriebild-Rückfall hängt an der Reihenfolge.** Steht der Hersteller-Rückfall (`ziel/…gallery-content.liquid:31`) vor unserer Farbsuche `tp-galerie-farbmedium`, ist das Medium nie leer und die Farbsuche läuft nicht: falsche Farbe als Startbild. Wird er ganz weggelassen, greift das konfliktfrei eingelaufene `elsif hide_variants` (Z. 139) mit **leerer** Liste. Beides behalten, unsere Suche zuerst.
6. **Zwei `aria-label` an einem Link.** In `m/blocks__image.liquid` liegt nur die Berechnung im Konflikt; beide Attribute am `<a>` laufen konfliktfrei ein. Der Browser nimmt das erste, also unseres.
7. **Durchgestrichene Werte bedeuten jetzt etwas anderes.** 4.5.1 streicht auch Werte, deren Kombination es nicht gibt (`ziel/snippets/variant-main-picker.liquid:116`). Bei Läufern führt nicht jede Farbe jede Breite (Issue 3017): dort erscheinen künftig durchgestrichene Knöpfe. Unser Gewählt-Zustand schließt `data-option-available='false'` aus. Sichtprüfung nötig, Wortlaut „nicht verfügbar“ ansehen.
8. **Empfehlungsblock ohne Produkt.** Unsere Entfernung von `closest.product` überlebt das Zusammenführen in `blocks/product-recommendations.liquid`. Heute ungenutzt (Vorlagen nutzen nur die gleichnamige Section), beim Einsetzen des Blocks aber falsch.
9. **`aria-current` nur im Paket.** Skripte, `slideshow-controls` und `product-media-gallery-content` müssen gemeinsam umgestellt sein. Wer bei einer Datei den Hersteller-Stand nimmt, verliert die Markierung des aktiven Vorschaubilds, ohne dass ein Test anschlägt.
10. **CSS im Variantenwähler nicht doppelt führen.** Der Konfliktblock enthält neben unseren Regeln die komplette alte Hersteller-Fassung. Wird „unser“ ganz übernommen, überlagert altes CSS das neue `variant-picker-styles`, und die beiden neuen `render` fehlen.
11. **Icon in der Kaufleiste.** Der Hersteller hat `add-to-cart-icon` dort entfernt. Unsere Handy-Regel blendet das Symbol über genau diese Klasse aus; Klasse behalten.

#### (a) JSON-LD und Meta

| Stelle | 3.5.1 und 4.5.1 | Unser Stand | Folge |
|---|---|---|---|
| sections/product-information | `closest.product \| structured_data` (Z. 1–2) | `tp-product-structured-data` (Z. 3) | Läuft konfliktfrei auf **unser** Snippet; kein doppeltes Product |
| sections/featured-product, featured-product-information | `structured_data` (Z. 1–2) | unser Snippet (Z. 3) | wie oben; in keiner Vorlage genutzt |
| sections/header | Organization (`ziel` Z. 326) | eigener Unternehmensknoten mit fester `@id` (Z. 335), WebSite nur Startseite (Z. 449) | Zusammengeführt stehen nur unsere zwei Blöcke (`m` Z. 374, 488) |
| sections/main-blog-post | `article \| structured_data` | unverändert | kein Handlungsbedarf |
| snippets/product-information-content | keine | BreadcrumbList (Z. 249) | geht verloren, wenn im großen Konflikt der Hersteller-Stand genommen wird |

- **Doppelt oder falsch wird es nur**, wenn bei den drei Produkt-Sections der Hersteller-Stand genommen und unser Snippet zusätzlich eingesetzt wird. Wird es vergessen, erscheint das Kern-JSON-LD: Rechenpreise je 0,01 m² als Angebot, dazu die SKU, die der Inhaber bewusst heraushält (Kopfkommentar `tp-product-structured-data`).
- `view-event-payload` (`standard_event_data`, `ziel/snippets/product-information-content.liquid:111`) ist **kein** JSON-LD, sondern Ereignisdaten im Attribut.
- Canonical, OG, Titel und Beschreibung ändert der Hersteller nicht; unser Stand bleibt vollständig erhalten.
- Prüfung nach der Umstellung: je Seitentyp genau ein Product/ProductGroup, eine BreadcrumbList, ein Unternehmensknoten, ein Canonical.

#### (b) Leser von `variant:update`

Feldzuordnung: alt `event.detail.resource` → neu `(await event.promise).detail.resource`; `detail.data.html` → `.detail.html`; `detail.data.productId` → `.detail.productId`; `detail.data.newProduct` → `.detail.newProduct`. `resource` ist weiter das Varianten-JSON aus dem Wähler (Preis in Cent), bei fehlender Kombination `null`. Schnelles Umschalten lässt das Versprechen mit `AbortError` scheitern, jeder Leser braucht also ein `.catch`.

| Leser | Liest | Ohne Anpassung |
|---|---|---|
| blocks/paket-auswahl:1400 | resource.id, resource.price, productId | **alte Variante und alter Preis** im Rechner, kein Rückfall |
| tp-einfass-konfigurator.js:2124, tp-laengen-zuschnitt.js:782 (zusätzlich gefunden) | productId, resource.id | Nach Farbe → Breite kann die alte Variante bleiben; genau der dort beschriebene frühere Fehler |
| tp-farbe.js:14 | resource.id, productId, newProduct | **Farbnummer der Bestellposition** bleibt auf der alten Farbe, kein Rückfall |
| tp-leisten-vorschau.js:95, tp-nachmass-hinweis.js:22, tp-mass-kaufangaben.js:37, tp-groessen-form:266 | html | Bild, Kasten, Preisbeispiele, FAQ-JSON-LD und Größenliste bleiben stehen. Nur `tp-nachmass-hinweis` und `tp-mass-kaufangaben` hören zusätzlich auf `tp:farbe-wechsel` |
| tp-funnel-events:173, 500 (zusätzlich gefunden) | resource.id, 2-Sekunden-Fenster | Farbwechsel-Messung über den nativen Wähler fehlt |
| tp-zubehoer-menge:335 | nur Zeitpunkt, liest `input[name=id]` | Rückfall 80/500 ms nach `change`; bei langsamer Leitung alte Menge |
| tp-farbauswahl.js:85, tp-leisten-farbwahl.js:222, tp-groessen.js:72 | angehakte Felder | Rückfall über `change`; Abgleich nach dem Neuaufbau des Wählers entfällt |
| tp-teppich-struktur:106 (80 ms), tp-einfass-wechsel:235 (60 ms), tp-kanten-leiste:39 (150 ms) | `?variant=` bzw. Kacheln im Konfigurator | Rückfall über `change`; die Adresse setzt 4.5.1 wie bisher sofort. Kanten-Leiste hängt am Konfigurator |
| color-swatch-picker | sendet nur `tp:farbe-wechsel`, kein Leser (Z. 899, 916 sind Kommentare) | nicht betroffen |

**Zeitannahmen:** Alle kurzen Wartezeiten (0, 60, 80, 150 ms) rechnen ab „Abruf fertig, Wähler neu aufgebaut“. Beim neuen Startereignis laufen sie vor der Serverantwort ab. Sie stimmen wieder, sobald erst nach `event.promise` gestartet wird.

**Empfehlung: eine Brücke statt rund 17 Umbauten.** Ein kleines eigenes Skript hört am `document` auf `shopify:product:select`, wartet `event.promise` ab und sendet auf `event.target` ein `variant:update` in alter Form (`detail.resource`, `detail.data.{html, productId, newProduct}`), nur wenn `html` da ist, mit `.catch`. Kein Kern-Skript in 4.5.1 hört noch auf den alten Namen, also keine Doppelwirkung. Die Kern-Leser hängen an der Section und damit vor dem `document`; ihr Nachlauf ist zuerst angemeldet, das Kaufformular trägt dann schon die neue ID. Muss vor dem ersten Wechsel geladen sein.

#### (c) Kopplung an Galerie-Markup

Alle geprüften Klassen und Attribute gibt es in 4.5.1 noch: `media-gallery`, `slideshow-component`, `slideshow-slide`, `data-media-id`, `product-media-container`, `product-media-constraint-wrapper`, `product-media__image`, `dialog-zoomed-gallery`, `slideshow-controls__thumbnails-container`, `constrain-height`, `--constrained-height`, `data-product-grid-content`, `group-block-content`. Auch `gallery.slideshow` (`ziel/assets/media-gallery.js:88`) und `select()` (`slideshow.js:193`) bleiben, ebenso `data_max_resolution` (`product-media.liquid:75`).

- `tp-mass-auswahl.js/.css`, `tp-galerie-handy-ratio`, `tp-mass-galerie-stil`: Selektoren gültig. Die Maßteppich-Höhe `height: var(--constrained-height)` wird durch Falle 4 mit kleiner.
- `tp-gallery-zoom-script` und `tp-gallery-drag-script`: laden nur später, weiter nutzbar. Beim Zusammenführen die Original-`<script>` nicht wieder hereinholen.

#### (d) `variant-main-picker` aus `color-swatch-picker`

Aufruf `unser/blocks/color-swatch-picker.liquid:22` mit `product_resource, section, product, block, variant_style: 'dropdowns'`. Die vier Kernparameter gibt es unverändert. `variant_style` ist **unser** Zusatz: ohne ihn liest 4.5.1 `block.settings.variant_style`; der Farbblock hat diese Einstellung nicht, es würde keine Auswahl gerendert. Zweig greift nur ohne Farboption in der Vorlage `wunschmass-fertig`. Die neuen Einstellungen (`variant_style_class`, `option_label_text_color`) sind dort leer und damit unschädlich.

### Eingriffe, die entfallen könnten

- `drag-zoom-wrapper.js` komplett, `swatches.liquid` komplett (CSS ohne Element).
- Entfernung von `closest.product` in `blocks/product-recommendations.liquid`.
- Galerie unter dem Kopf (`unser/snippets/product-information-content.liquid`, „Shopvergleich 4a“): 4.4.0 behebt „sticky header covering the top of sticky product media“. Der Hersteller hängt es aber an `data-sticky-state='active'`; unser Kommentar warnt, dass dieser Wert im Modus „always“ (bei uns eingestellt) je nach Browser ausblieb. Erst nach Test bei 1024 px entfernen.
- Zuschläge 120/200 px beim Hauptbild: Vorschaubild-Anteil entfällt, nur die Höhe unserer Kaufleiste (rund 80 px) bleibt.
- `image.liquid`: `aria-label` für Shop-Links macht der Hersteller selbst; unser Rückfall bleibt nur für Fälle ohne Namen.
- `product-media`: Priorität `auto` als Vorgabe; Breite 640 ist jetzt dabei. Eigene Galeriebreiten bleiben sinnvoll (480, 600, 720).

## B: Kategorie, Filter, Suche, Karten

### Fallen

1. **`tp-preisklassen.js` hört auf nichts mehr, ohne Fehler.** `ThemeEvents.FilterUpdate` gibt es in `ziel/assets/events.js` nicht, der Listener hängt dann an „undefined“. Kacheln zeigen alte Zahlen und Links. Die Tests lösen `filter:update` selbst aus und bleiben grün (`tp-preisklassen.test.mjs:162, :175`, ebenso boden-auswahl, standardteppiche-auswahl, tp-leisten-serverfilter).
2. **„Passend dazu“ im Warenkorb.** `unser/sections/product-list.liquid:399` hört auf `cart:update`. Nur den Namen zu tauschen reicht nicht: `shopify:cart:lines-update` kommt beim Start, der Abruf läse den alten Warenkorb. Erst `event.promise` abwarten. `cart-passend-dazu.test.mjs` bliebe grün.
3. **Doppeltes `connectedCallback` in der Sortierung.** `m/assets__facets.js:815` und `:821` laufen konfliktfrei zusammen, gültig ist nur das zweite. Die neue `requiredRefs`-Regel ginge verloren. Beide zusammenlegen.
4. **Fokus im Filterfenster.** `.facets-drawer__close` (`unser/assets/facets.js:58, :587`) gibt es nicht mehr, der Knopf heißt `.theme-drawer__close-button` (`ziel/snippets/theme-drawer-header.liquid:32`). Wegen `?.focus` still.
5. **Linkstil `link` → `button-unstyled`.** Betrifft `_product-list-button` (`link--<id>`), `tp-start-abschnitte.css`, `tp-mobil.liquid` und die Vorlagenwerte in `index.json` und `cart.json`. Trefferflächen und Startseiten-Links verlieren sonst still ihre Gestaltung.
6. **Kind-Selektor auf `results-list`.** `unser/assets/tp-mass-finder.css:82` (`.shopify-section:has(> results-list)`) greift nicht mehr, weil `<collection-component>` dazwischenliegt (`ziel/sections/main-collection.liquid:35`). Das `>` streichen.
7. **Desktop scrollt nicht mehr das Fenster.** Ab 990 px scrollt `.page-wrapper` (`ziel/assets/scroll-container.js:11-19`, `ziel/assets/base.css:29 ff.`). `window.scrollY` bleibt dort 0. Betroffen: `tp-nach-oben.liquid:113, :131, :145`, `tp-sticky-kontakt.liquid:73, :78`, `tp-zubehoer-produkte.liquid:382`, `tp-sample-request.js:65`. `tp-funnel-events.liquid:499` ist nicht betroffen, es hört in der Capture-Phase mit.
8. **Endlos-Laden überschreibt neue Filter.** Nach `await yieldToMainThread()` schreibt `history.pushState` die alte Folgeseite (`ziel/assets/paginated-list.js:207`, `:260`). Unsere Prüfung steht davor (`unser/assets/paginated-list.js:215`, `:252`) und muss danach wiederholt werden.
9. **Ein-Bild-Zweig der Kartengalerie.** Der Hersteller rendert bei genau einem Medium `product.featured_media` direkt (`ziel/snippets/card-gallery.liquid`, Zweig `product.media.size == 1`), an unseren Bildstufen und dem Zuschnitt vorbei.
10. **Kartenlink.** Der Hersteller setzt `product.url` (`ziel/snippets/product-card.liquid:86`, `card-gallery.liquid:94`). Ohne `tp_kartenlink` öffnet die Karte eine andere Farbe, als sie zeigt.
11. **Reihenfolge im CSS.** Kernregeln wandern aus `base.css` in `styles.css`. Dort gilt sections → blocks → snippets, je alphabetisch (am Live-Stylesheet bestimmt). Bei gleicher Gewichtung gewinnt also `snippets/product-card-styles` gegen `snippets/product-card` und gegen alle Blöcke. Der Abgleich gleicher Selektoren fand Überschneidungen vor allem bei `.card-gallery`, `.compare-at-price`, `.price-item__group` und `.facets__pill-label`; per Sichtvergleich prüfen.
12. **Popstate.** Der Hersteller gleicht Filter bei Zurück/Vorwärts nicht ab (popstate nur in `scroll-container.js:117`). Unser Handler ruft das entfallene `FilterUpdateEvent` auf (`m/assets__facets.js:321`), ohne Konfliktmarke, und bräche mit einem Fehler ab.

### Kopplungen

**(a) Leser von `filter:update`.** Ersatz ist `shopify:collection:update`. Der Zeitpunkt passt: `pushState` läuft vor dem Ereignis (`ziel/assets/facets.js:95` → `:101-107`, `:165` → `:166-170`). Beim Ereignis ist die Adresse also neu, die Antwort aber noch nicht da, wie heute. `detail.queryParams` hat keinen gleichwertigen Ersatz (`event.productFilters` ist anders aufgebaut): `window.location.search` lesen.

| Stelle | Umstellung |
|---|---|
| assets/tp-preisklassen.js:19, :24 | `ThemeEvents.FilterUpdate` → `'shopify:collection:update'`, Import `@theme/events` streichen |
| assets/tp-leisten-filter.js:122 | Name tauschen. Hört auch auf popstate: sendet facets.js dort weiter ein Ereignis, läuft es wie heute doppelt (abgesichert über `version`) |
| assets/tp-teppich-rechner.js:748 | Name tauschen |
| assets/tp-teppich-rechner.js:893-895 | Name tauschen, `filterKlasse(window.location.search)` |
| sections/tp-boden-auswahl.liquid:200 | Name tauschen |
| sections/tp-standardteppiche-einstiege.liquid:113 | Name tauschen |

`shopify:search:update` nicht mit abonnieren: Die Schnellsuche im Kopf sendet es auf jeder Seite bei jeder Suchanfrage (`ziel/assets/predictive-search.js:358`).

**(b) `product-title`.** Die Komponente wurde in 3.5.1 nur für Karten ohne Bild benutzt (`base/snippets/card-gallery.liquid:176`). `blocks/tp-card-title` und `snippets/tp-card-title-display` kürzen den Text in Liquid und hängen nicht davon ab. Zu entfernen sind die drei Verweise in `unser/snippets/scripts.liquid:33, :110, :196` und die toten Selektoren `product-title h3` in `unser/snippets/product-card.liquid:248, :258`.

**(c) CSS-Umzug.** Im Live-Shop am 22.12. gemessen: Warenkorb, Teppichboden und Musterseite laden dieselbe `compiled_assets/styles.css` (502.870 Bytes) mit den Regeln aller Dateien. So ausgeliefert, braucht unser Code keine zusätzlichen Style-Snippets. Shopifys Dokumentation beschreibt aber eine Teilmenge je Seite („render tree“), und der Hersteller rendert die Snippets genau dafür. Als Vorsorge:

| Eigener Baustein | Zusätzlich rendern |
|---|---|
| sections/tp-zuletzt-angesehen (Hülle und Merkliste, Karten kommen per Abruf) | `product-card-styles`, `price-styles`, `text-block-styles`, `product-badges-styles`, `slideshow-styles`, `product-media-container-styles` |
| blocks/tp-kategorie-text, blocks/price_custom (Klasse `text-block`) | `text-block-styles` |
| sections/tp-zubehoer-produkte, tp-boden-finder-daten, blocks/tp-card-title, tp-suche-produktzeile | nichts, sie rendern Kernbausteine, die ihre Stile mitbringen |
| snippets/tp-laengen-preis | nur, wenn `snippets/price` künftig kein `price-styles` rendert (einziger Aufrufer) |

**(d) Selektoren.** `product-card`, `.product-card__content`, `.product-card__link`, `.card-gallery`, `product-price`, `.product-grid__item`, `.product-media__image`, `.resource-list…`, `#search-modal` und `showDialog()` gibt es in 4.5.1 noch. `tp-kartenraster`, `tp-suche.js` und `tp-zubehoer-produkte.css` bleiben damit gültig. Nicht mehr vorhanden:

- `a.link` (Fallen 5): `tp-start-abschnitte.css:567-597`, `tp-mobil.liquid:78, :184, :195`
- `.price__sale`, `.price-item--sale`, `.price__regular`: kommen heute aus unserem `snippets/price.liquid:398-421`. Wird dort der Hersteller-Stand genommen, laufen `tp-gestaltung:330`, `tp-rabatt-badge-styles:26` und `tp-suche-ergebnisse:539` leer.

**(e) Fehlende 300–400 Zeilen.** Bewusst verschoben, nichts gelöscht: Commit 4837a5f29 (#478) hat das CSS nach `assets/product-hotspots.css` und `assets/layered-slideshow.css` ausgelagert, damit es nicht in der globalen `styles.css` liegt. Der Vergleich mit dem Original zeigt nur die ergänzte Kopfzeile. Beide Abschnitte kommen in keiner Vorlage und keiner Section-Gruppe vor.

### Eingriffe, die entfallen könnten

- `facets.js`: Auswahl bei doppeltem `sort_by` (`unser/assets/facets.js:84-86`), weil je Formular nur noch Select oder Radio gerendert wird.
- `card-gallery`: Anpassung `100vw` → halbe Breite nur für zweispaltige Mobilraster (jetzt `mobile_size`). Unsere Vorlagen stehen auf „large“, die 132-px-Angabe bleibt nötig.
- `resource-image`: eigener Lazy-Umbau, durch den Parameter `loading` ersetzbar.
- `product-card`: `{% style %}` nur in der Editor-Vorschau macht der Hersteller jetzt genauso.
- `_product-card-gallery`: `aria-hidden` am Zoom-Titel; er ist per `display: none` verborgen, die Zoom-Ansicht ist überall aus.
- `product-hotspots`, `layered-slideshow`, `_hotspot-product`: alle Eingriffe samt zwei CSS-Dateien, da ungenutzt.
- `section-rendering-product-card`: keine inhaltliche Änderung.
- `product-title`: Verweise und Selektoren.

## B: Kopf, Fuß, Grundgerüst

### Fallen

1. **Schwarzer Fuß.** `ziel:sections/footer.liquid:180–182`: `background_color` hat als Standard die Vordergrundfarbe. Wird in `footer-group.json` nur `color_scheme` gestrichen, gilt dieser Standard. Ausdrücklich Weiß setzen.
2. **Palette kommt nicht mit dem Deploy.** `docs/WORKFLOW.md:19`: `settings_data.json` wird beim Preview-Push nicht überschrieben. Ohne eigenen Schritt zeigt das Zieltheme die Herstellerstandards (z. B. Rabatt-Badge schwarz).
3. **`--color-border` wird dunkel.** Bisher `#0000000f`, jetzt Textfarbe (`ziel:color-palette.liquid`, `:root`). Kein Konflikt, kein Fehler. Betroffen: `tp-anfrage-formular:116`, `tp-perfect-mix:97`, `tp-cart-beratung:248`, `tp-muster-beratungsanfrage:141`, `tp-nadelfilz-stufen.css:6`, `tp-zubehoer-produkte.css:37` und die Trennlinie im Kopf (`divider_width: 1`, `ziel:header.liquid:799`).
4. **Kopf-Gestaltung fällt still aus.** Das Band der Menüzeile (`tp-nav.css`, `.header__row--bottom { background-color }`) verliert gegen `background-color: transparent !important` (`ziel:header.liquid:787`). Das 44-px-Logo (`tp-nav.css:1058`) greift wegen der entfallenen Klasse nicht mehr. Die rote Linie am geöffneten Punkt (`tp-nav.css:941`, `[aria-expanded]` am Link) bleibt nicht mehr stehen, sobald die Maus im Fenster ist.
5. **Pfeil-nach-unten tot.** `tp-menue-tastatur.js` verlangt `aria-haspopup` am Link; in 4.5.1 trägt es nur der „Mehr“-Knopf (`ziel:_header-menu.liquid:180`).
6. **Menükacheln in einer Spalte.** `m:mega-menu-list.liquid:177–187` und `:340` laufen konfliktfrei ein: Punkte ohne Kollektionsbild gelten als „ohne Bild“ und stapeln sich, auch wenn unsere Kachel ein Bild liefert (Service & Verlegung).
7. **Leere Artikel mit Standardvorlage** (nicht der Ratgeber, der nutzt `article.ratgeber.json`)**.** `ziel:main-blog-post.liquid:24` gibt nur noch `content_for 'blocks'` aus. Unser `article.json` (`static: true`, ohne `block_order`) würde Titel und Inhalt nicht mehr liefern.
8. **Zweites `main`.** Im Konflikt `m:theme.liquid:192–229` enthält „unsere“ Seite ein zweites `main` und `footer`; die Hersteller-Seite allein verliert Brotkrumen, `tabindex` und „Zuletzt angesehen“.
9. **Neue Steuertexte.** `de.json` bringt `…_with_fees`-Schlüssel mit „Zollgebühren und Steuern“ neben unseren „Inkl. MwSt.“-Texten.
10. **Offener `span`.** `m:_header-menu.liquid:131` öffnet `.menu-list__trigger` konfliktfrei bei `link.links != blank`, geschlossen wird er im Konfliktblock. Wer dort `tp_has_submenu` nimmt, schließt bei Linoleum/Kontakt einen nie geöffneten `span`.
11. **Goldbraune Akzente.** `var(--color-primary, #c8891e)` in beiden Rechnern fällt auf den Ersatzwert; sichtbar mindestens beim Überfahren des Knopfs (`tp-boden-rechner.css:97`).

### Eigene Abschnitte und Variablen

- **16 eigene Sektionen** nutzen `color-{{ …color_scheme }}`, als Paar `section-background` + `section` oder als einfache Hülle (tp-leisten-beratung, -einstiege, -hero, tp-merkliste, tp-nadelfilz-stufen, tp-preisklassen, tp-service-einstieg, tp-verlegegebiet, tp-verlegeservice, -kontakt, tp-widerruf, tp-zubehoer-hero, -kacheln, -produkte, tp-zuletzt-angesehen, tp-zwei-wege); dazu `tp-zuletzt-group.json` als Daten. Umbau nach Muster `ziel:sections/main-404.liquid:1–12`, Feld `background_color` (leer = Seitenfarbe).
- `blocks/color-swatch-picker`, `blocks/paket-auswahl`: **Fehlalarm**. Die Klassen heißen nur `color-swatch-picker__…` bzw. `tp-rail-color-…`.
- `snippets/tp-flor-navigation.liquid:38`: `color-{{ settings.popover_color_scheme }}` → `color-custom-popover`.
- **`--color-primary`** (weg): `tp-boden-rechner.css:8`, `tp-rollware-rechner.liquid:241`, `tp-cart-beratung.liquid:298`, dazu Auswahlwerte in `price_custom`, `tp-card-title`, `tp-product-h1`. **`--color-foreground-heading`** (weg): nur Auswahlwerte in denselben drei Blöcken; in unseren JSON-Dateien ist überall `var(--color-foreground)` gewählt (397 ×), also derzeit ohne Wirkung.
- **Übrige `--color-*` in eigenem Code** sind in 4.5.1 alle an `:root` definiert: `-background`, `-background-rgb`, `-border`, `-error`, `-foreground` (510 Stellen in 116 Dateien), `-foreground-rgb`, `-input-background`, `-input-text`, `-primary-button-background/-text`. Geändert hat sich die Bedeutung von `--color-border` (Falle 3).
- Alle übrigen Variablen auf eigenen Zeilen: keine weitere fehlt (Abgleich aller `var(--…)` in 605 eigenen Dateien und in unseren Zeilen der Kerndateien).
- Schnellste sichere Brücke: in `tp-gestaltung` an `:root` `--color-primary` und `--color-foreground-heading` definieren.

### Kopplung an das Kopf-Markup

- Von allen Klassen, IDs und Attributen in `tp-nav.css`, `tp-mega-menu.css`, `tp-drawer-nav*`, `tp-mobil`, `tp-kopf-suche`, `tp-menu-*` fehlt im Ziel **nur** `header-logo__image-container`. `tp-megamenu.liquid` ist bewusst leer.
- Vorhanden, aber mit anderer Bedeutung: `aria-expanded`/`aria-haspopup` sitzen nicht mehr am Link, sondern `aria-expanded` am Knopf `.menu-list__disclosure` (Fallen 4 und 5).
- `tp-nav.css`, letzter Block (`.header .cart-drawer`, `margin-inline-end: 0`): die Regel des Herstellers, die er ausgleicht, ist aus `header-actions` entfallen; eigener Block wird überflüssig.
- 1100-px-Grenze: überlebt an den zwei Stellen in `m:sections/header.liquid:716,732` und `m:blocks/_header-menu.liquid:302`. Keine neue Umschaltregel bei 750 px gefunden.
- `:root[scroll-lock]` (Cookie-Banner) gilt weiter (`ziel:assets/utilities.js:440`).

### Skripte und Schriften

- Importmap neu: `@shopify/events` (fremde Adresse cdn.shopify.com), `view-event-elements`, `variant-resolution`, `component-cart-items`, `scroll-container`, `theme-drawer`; weg: `product-title`, `popover-polyfill`. Unser Eintrag `@theme/tp-cart-artikelzahl` muss hinein.
- Eigener Code importiert nur `@theme/events`, `recently-viewed-products`, `section-renderer`; alle drei bestehen.
- `standard-actions-override.js` ist auf Dokumentreihenfolge angewiesen (Kommentar in `ziel:snippets/scripts.liquid`): nicht in `tp-skript-spaet` verschieben, `page-view-event.js` ebenso nicht.
- `popover-polyfill.js`: der Hersteller lädt es nur noch bei fehlender Browser-Unterstützung und wartet darauf (`anchored-popover.js:234`); unser Spätladen entfällt.
- Schriften: `@font-face` weiter in `theme-styles-variables.liquid`, keine Vorladung mehr (nur noch `gift_card.liquid`). `tp-spaet-laden` (`style[data-tp-spaet]`) bleibt brauchbar.

### CSS aus base.css

171 Klassen verlassen `base.css`. Ihre Regeln kommen nur, wenn das passende Snippet gerendert wird (so die Anweisung in `ziel:snippets/price-styles.liquid:5–7`). Eigener Code, der solche Klassen selbst AUSGIBT:

| Eigene Datei | Klassen | Nötiges Snippet | Lage |
|---|---|---|---|
| snippets/tp-farbauswahl (Handy-Blatt, aus color-swatch-picker, tp-leisten-farbwahl) | `dialog-modal`, `dialog-closing` | `dialog-styles` | **fehlt**; kommt nur zufällig über `search-modal` mit |
| blocks/price_custom (5 Vorlagen) | `tax-note`, `installments`, `payment-terms` | `price-styles`, `payment-terms-styles` | **fehlt**, rendert `price` nicht |
| snippets/tp-laengen-preis | `price`, `compare-at-price`, `price-item__group` | `price-styles` | über `price.liquid` gedeckt |
| snippets/tp-cart-gruppe, tp-cart-flaeche | `cart-primary-typography` | `cart-typography-styles` | über `cart-products` gedeckt |
| snippets/tp-flor-navigation | `facets__panel`, `icon-animated` | `summary-icon-styles` | über `accordion-custom-component` gedeckt |
| sections/tp-zubehoer-produkte | `resource-list__item` | `resource-list-styles` | über `resource-list` gedeckt |

Alle übrigen Treffer sind nur Selektoren auf Hersteller-Markup (z. B. `tp-kartenraster`, `tp-gestaltung`, `tp-bewegung`). Dort ändert sich die Ladereihenfolge: Regeln gleicher Genauigkeit aus `base.css` standen bisher vor unseren, jetzt kommen sie aus dem gebündelten Sektions-CSS. Wirkung ungeprüft.

### Eingriffe, die entfallen könnten

- Esc samt Fokusrückgabe in `header-menu.js` und `on:focus` entfernt: macht der Hersteller seit 4.1.4 selbst, dazu eigener Aufklapp-Knopf.
- `assets/tp-menue-tastatur.js`: durch diesen Knopf ersetzbar.
- `role="listitem"` am „Mehr“-Knopf: vom Hersteller entfernt.
- `snippets/fonts.liquid` ganz; Spätladen des Popover-Ersatzes.
- Mengenfeld mind. 24 px: Hersteller hat `min-width: 3ch` (4.1.5); ob das 24 px erreicht, messen.
- `.cart-drawer`-Rand in `tp-nav.css`; `quick-add`-Bedingung in `scripts.liquid` (jetzt beim Hersteller).

# Anhang C: Farbtabelle für K1b

„Falle n“ meint hier die Fallen aus „B: Kopf, Fuß, Grundgerüst“.

**Verfahren.** Alt: Klasse `.color-<schema>` setzt den kompletten Satz `--color-*` (`unser:snippets/color-schemes.liquid:36`). Neu: ein globaler Satz an `:root` (`ziel:snippets/color-palette.liquid:150 ff.`). Abweichende Bereiche bekommen `color-custom-<id>` und `{% render 'contrast-override', background_color:, text_color:, section_id: %}`. Dieser Baustein setzt nur Hintergrund, Vordergrund, gedämpfte Töne, Rahmen und Deckkraftwerte, KEINE Knopf-, Eingabe- oder Variantenfarben. Ohne Hintergrundfarbe wird nichts ausgegeben. Popover, Schublade und Badges: `color-custom-popover`, `-drawer`, `-badge-sale`, `-badge-sold-out`.

**Welche Schemata wirken wirklich?** Gezählt über alle `templates/**/*.json` und `sections/*.json`: 164 × `scheme-1`, 7 × `scheme-2`, 1 × `scheme-6`. `scheme-3` nur als Badge „ausverkauft“ in den Einstellungen; `scheme-4`, `scheme-5` und `scheme-58084d4c…` sind nirgends zugewiesen.

| Fundstelle ungleich `scheme-1` | Wert | Ersatz |
|---|---|---|
| templates/cart.json, `cart-page-summary` (`_cart-summary`, `inherit_color_scheme: false`) | scheme-2 | Block hat in 4.5.1 `background_color` → `#f5f5f5` |
| collection.bodenleisten.json: `hero`, `beratung` | scheme-2 | eigene Sektion, neues Feld → `#f5f5f5` |
| collection.zubehoer.json, .zubehoer-profile.json, .zubehoer-unterkategorie.json: je `hero` | scheme-2 | wie oben |
| product.fixpreis.json: `beratung` | scheme-2 | wie oben |
| header-group.json: `color_scheme_transparent` | scheme-6 | entfällt (transparenter Kopf überall aus) |

**Vorschlag Abbildung (Grundlage `scheme-1`)**

| 4.5.1-Einstellung | Alt | Vorschlag | 1:1? |
|---|---|---|---|
| `color_palette` | – | background `#ffffff`, foreground `#000000`, color1 `#303030`, color2 `#f5f5f5`, color3 `#dfdfdf`, color4 `#eef1ea` | – |
| `page_background_color` | `#ffffff` | `#ffffff` | ja |
| `page_text_color` | `#000000cf` | `#303030` (= dieselbe Farbe auf Weiß gerechnet) | sichtbar gleich; das Feld hat kein `"alpha": true` |
| – (Überschriften `#000000`) | `--font-hN--color` | kein Feld mehr; Regel in eigener CSS-Datei, sonst Überschriften in Textfarbe | **nein** |
| – (`primary`, `primary_hover`) | `#000000cf` / `#000000` | entfällt | **nein** |
| – (`border` `#0000000f`) | `--color-border` | kein globales Feld: `--color-border` = Textfarbe | **nein** (Falle 3) |
| `palette_primary_button_*` | `#000000` / `#ffffff` / Rand `#000000` | gleich | ja |
| `palette_secondary_button_*` | `rgba(0,0,0,0)` / `#000000` / `#000000` | gleich | ja |
| `palette_input_*` | `#ffffffc7` / `#333333` / `#dfdfdf` | `#ffffff` / `#333333` / `#dfdfdf` | auf Weiß gleich |
| `palette_variant_*` | `#ffffff` / `#000000` / `#00000021` | gleich (Alpha erlaubt) | ja |
| `palette_selected_variant_*` | `#000000` / `#ffffff` / `#000000` | gleich | ja |
| `badge_sale_background_color` / `_text_color` | scheme-1 | `#ffffff` / `#303030`; Standard wäre schwarz | ja, muss gesetzt werden |
| `badge_sold_out_*` | scheme-3 | `#eef1ea` / `#303030` | ja |
| `popover_*`, `drawer_*` Hintergrund/Text | scheme-1 (Standard) | `#ffffff` / `#303030` | ja |
| `drawer_border_color` | 1 px, 50 % von `border` (schwarz) | `#00000080`; Standard wäre volles Schwarz | ja |
| `popover_border_width` | `popover_border: none` | `0` | ja |
| `popover_shadow_color` | `#000000` | gleich | ja |
| – (`drawer_drop_shadow: true`) | Schatten | Feld entfernt, `color-palette.liquid:225` fragt es noch ab; Schatten entfällt | **nein** |

**Hover-Farben** sind keine Einstellung mehr, sondern werden berechnet (`util-palette-hover-shift`). `resolve-custom-hover` kennt zwar Hover-Parameter, im Ziel gibt es aber kein Einstellungsfeld dafür; es dient nur den „eigenen“ Knopf-Stilen einzelner Blöcke.

| | alt | 4.5.1 |
|---|---|---|
| Hauptknopf | `#333333` | Schwarz 15 % heller (≈ `#262626`) |
| Zweitknopf | `#fafafa`, Text `#333333` | 15 % Schwarz durchscheinend, Text `#000000` – sichtbar dunkler |
| Variante | `#f5f5f5`, Rand `#e6e6e6` | Weiß 5 % dunkler (≈ `#f2f2f2`), Rand Alpha 0,13 → 0,28 |
| gewählte Variante | `#1a1a1a` | ≈ `#262626` |
| Eingabefeld | `#00000003` | entfällt |

Exakte Alt-Werte gehen nur über eigene CSS-Variablen NACH `color-palette`. „In den Warenkorb“ ist nicht betroffen: `unser:snippets/tp-gestaltung.liquid:257` setzt eigene Werte.
