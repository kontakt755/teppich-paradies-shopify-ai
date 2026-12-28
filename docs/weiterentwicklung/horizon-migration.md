# Horizon-Migration (Backlog)

Die Migration auf eine neuere Horizon-Version läuft nur auf ausdrücklichen Auftrag
(`AGENTS.md`, „NIEMALS ohne ausdrückliche Freigabe“ und Backlog). Hier sammeln sich die
Punkte im unveränderten Horizon-Kern, die bewusst bis dahin warten – und seit 10.11.2026
der Migrationsplan (unten). **Der Plan ist nur Analyse: nichts davon ist umgesetzt.**

**Zum Arbeiten ab 04.01.2027:** [horizon-umstellungsplan-2027-01.md](horizon-umstellungsplan-2027-01.md)
(Stand 24.12.2026, Ziel 4.5.1): Schritte, Testpakete, stille Brüche und was an jeder geänderten Kern-Datei zu tun ist.
Hier bleiben Begründung und Entscheidungen E1 bis E7, dazu der [Stand vom 24.12.2026](#stand-24122026-bis-zum-start):
Kalender, seit dem Plan geänderte Kern-Dateien, offene PRs, offener Rückweg.

| Punkt | Dateien | Befund | Entscheidung |
|---|---|---|---|
| Vorschaubilder der Produktgalerie tragen `aria-selected` an Knöpfen | `snippets/slideshow-controls.liquid` (Z. ~117, ~170), `assets/slideshow.js` (Z. ~428), CSS-Selektoren auf `[aria-selected]` | axe meldet `aria-allowed-attr` und `scrollable-region-focusable`; die Knöpfe sind per Tab bedienbar | **Im Code seit 05.12.2026 erledigt** (Commit `10064bdf1`, w-312): Liquid, JS und CSS stehen auf `aria-current`. Beim Kernwechsel nicht verlieren: Horizon 4.5.1 setzt weiter `aria-selected` (Anhang A des Umstellungsplans). Offen bleibt die axe-Prüfung auf drei Produktseiten (Testpaket T8). |

---

# Migrationsplan auf Horizon 4.x (Stand 10.11.2026)

> **Nur noch Begründung, nicht danach arbeiten.** Überholt sind in diesem Kapitel: Ziel 4.1.3 und „neueste
> Version 4.4.0“ (jetzt 4.5.1), die Zahlen 128 Doppeländerungen und 71, 74 oder 91 Konfliktdateien,
> „sechs Schemata“ (es sind sieben), „rund 480“ `color_scheme`-Werte, V1 und V4 im Dezember, K2 als
> eigener Schritt (geht in K1b auf), N1 (erledigt) und der Rückweg ohne Befehl. Es gelten der Umstellungsplan
> und die Abschnitte „Entschieden am 22.12.2026“ und „Stand 24.12.2026“ unten.

## Kurzfassung

- Das Repository trägt **Horizon 3.5.1**. Der Sprung auf 4.1.3 ist kein Fehlerbehebungs-Update:
  4.0.0 ersetzt die Farbschemata durch eine Farbpalette und die Warenkorb-/Varianten-Ereignisse
  durch neue Standard-Ereignisse. Beides trifft eigenen Code direkt.
- **4.1.3 ist nicht mehr aktuell.** Der Hersteller steht bei 4.4.0 (04.11.2026). Der teure Teil
  ist 3.5.1 → 4.0.0; danach sind die Schritte kleiner. Empfehlung: Ziel ist die beim Start
  neueste 4.x, nicht 4.1.3.
- Der Kernwechsel lässt sich **nicht** in kleinen Live-Schritten ausrollen (Farben, CSS und
  Skripte hängen zusammen). Klein und einzeln deploybar sind die Vorarbeiten davor und die
  Nacharbeiten danach; der Wechsel selbst ist ein Livegang mit klarem Rückweg.
- Geschätzter Aufwand: **11–15 Arbeitstage** Agentenzeit plus 2–3 Stunden Sichtprüfung des Inhabers.
- Empfehlung: **migrieren, aber nicht vor Mitte Januar 2027.** Im Dezember nur Vorarbeiten ohne
  Theme-Wirkung (V1, V4).

## Ausgangsstand mit Beleg

| Was | Wert | Beleg |
|---|---|---|
| Version im Repository | 3.5.1 | `config/settings_schema.json`, `theme_version`; unverändert seit dem Basis-Commit `eb5a5dc8` (12.08.2026) |
| Hersteller-Stand 3.5.1 | Commit `45c7db5` (22.05.2026) | `github.com/Shopify/horizon`, Commit „Horizon v3.5.1“ (das Repository hat keine Tags, die Version steht im Commit-Titel) |
| Hersteller-Stand 4.1.3 | Commit `cd022a3` (16.07.2026) | wie oben |
| Neueste Version | 4.4.0, Commit `b2b74b0` (04.11.2026) | wie oben; dazwischen 4.1.4, 4.1.5, 4.2.0, 4.3.0 |
| Umfang 3.5.1 → 4.0.0 | 257 Dateien, +10 593 / −5 174 Zeilen | `git diff --shortstat` ohne `locales/` |
| Umfang 4.0.0 → 4.1.3 | 116 Dateien, +5 357 / −2 872 | wie oben |
| Umfang 4.1.3 → 4.4.0 | 188 Dateien, +4 300 / −1 974 | wie oben |

Nachrechnen: Hersteller-Repository klonen, beide Commits mit `git archive` entpacken und jede
Datei aus `assets/ blocks/ sections/ snippets/ layout/ config/ locales/ templates/` dreifach
vergleichen (Basis 3.5.1, unser `main` bei `63ff8fd3`, Ziel 4.1.3), Konflikte mit
`git merge-file -p` zählen. Ein fertiges Werkzeug dafür gibt es noch nicht (Schritt V1).

### Dreiwege-Vergleich (943 Dateien)

| Unser Stand | Hersteller 3.5.1 → 4.1.3 | Dateien | Bedeutung |
|---|---|---:|---|
| eigene Datei (nicht im Kern) | – | 474 | bleibt; hängt aber teils am Kern (siehe unten) |
| von uns geändert | geändert | 224 | davon 96 nur zwei Leerzeilen am Dateianfang (kein echter Eingriff); **128 echte Doppeländerungen**, davon 50 Sprachdateien |
| unverändert | geändert | 72 | kann der Hersteller-Stand übernommen werden |
| – | neu | 51 | kommen dazu (u. a. `theme-drawer`, `color-palette`, `standard-actions-override.js`, viele `*-styles`-Snippets) |
| von uns geändert | unverändert | 23 | bleibt (9 davon echte Eingriffe, z. B. `snippets/header-row.liquid`, `snippets/tax-info.liquid`) |
| unverändert | unverändert | 96 | nichts zu tun |
| unverändert | entfernt | 2 | `assets/product-title-truncation.js` (noch eingebunden in `snippets/scripts.liquid` und `snippets/card-gallery.liquid`), `snippets/color-schemes.liquid` (eingebunden in `layout/theme.liquid`) |
| von uns gelöscht | geändert | 1 | `sections/header-announcements.liquid` – bleibt gelöscht |

Von den echten Doppeländerungen außerhalb der Sprachdateien lassen sich viele automatisch
zusammenführen; **71 Dateien haben mindestens einen Textkonflikt**, dazu 10 Sprachdateien.
Automatisch zusammengeführt heißt nicht richtig: auch konfliktfreie Dateien (z. B.
`assets/product-form.js`, 761 Hersteller-Zeilen) müssen getestet werden.

### Was 4.x inhaltlich ändert (Versionshinweise des Herstellers)

- **4.0.0:** Farbschemata entfernt, ersetzt durch Farbpalette und Farbeinstellungen je Block;
  Blogbeitrag aus umsortierbaren Blöcken; „Storefront Events & Actions“ (Warenkorb-Eingriffe von
  Apps und KI-Agenten ohne Neuladen); Warenkorb-Drawer, Filter-Drawer und Sticky-Kaufleiste überarbeitet.
- **4.1.0:** neuer Block für Produkt-Pflichthinweise („disclosures“), Hinweis-Tooltip im Warenkorb.
- **4.1.1:** Navigation in In-App-Browsern.
- **4.1.3:** Fehlerbehebungen (Untermenü beim Überfahren von unten, Filterfarben, ausverkaufte
  Varianten, Tracking-Parameter der Suche, kleinere CSS-Bündel, übersetzte Sektionsnamen).
- **4.1.4–4.4.0 (nicht Ziel des Auftrags):** viele Korrekturen an Warenkorb, Kopf, Menü und
  Karussells, Rechts-nach-links-Sprachen, schnellere erste Darstellung.

## Konfliktstellen nach Risiko

### Hoch

**1. Farbschemata → Farbpalette (4.0.0).**
Der Einstellungstyp `color_scheme` kommt in 4.1.3 in keiner Datei mehr vor (3.5.1: 90 Dateien,
72 Schema-Einstellungen). Bei uns: 106 Dateien und 86 Schema-Einstellungen, darunter 15 eigene
`tp-`-Schemata (17 `tp-`-Dateien nutzen Farbschemata). In 80 JSON-Dateien unter `templates/`
und `sections/` stehen rund 480 `color_scheme`-Werte, überwiegend leer oder `scheme-1`, sechsmal
`scheme-2`, einmal `scheme-6` (transparenter Kopf). `config/settings_data.json` trägt die
Schemata selbst. Zwei CSS-Variablen, die eigener Code nutzt, sind in 4.1.3 nirgends mehr
definiert: `--color-primary` (8 Stellen) und `--color-foreground-heading` (2 Stellen).
Zusatzproblem: `settings_data.json` gehört bei uns bewusst **nicht** zum Push
(`docs/lessons/settings-data-wechsel.md`); die umgestellte Datei muss einmalig gezielt auf das
Preview-Theme – das braucht eine ausdrückliche Freigabe (Entscheidung E4).

**2. Warenkorb- und Varianten-Ereignisse.**
`cart:update`, `variant:update` und `discount:update` gibt es in 4.1.3 nicht mehr
(`assets/events.js`). Ersatz sind `shopify:cart:lines-update`, `shopify:product:select`,
`shopify:cart:discount-update` aus dem Modul `@shopify/events`, das vom Shopify-CDN geladen wird.
Eigener Code hängt daran:
- `cart:update`: `assets/tp-cart-artikelzahl.js`, `tp-einfass-konfigurator.js`,
  `tp-laengen-zuschnitt.js`, `tp-muster-grenze.js`, `tp-unterlage-vorschlag.js`,
  `tp-zuschnitt-abgleich.js`, `snippets/tp-funnel-events.liquid`, `blocks/tp-rollware-rechner.liquid`,
  `blocks/paket-auswahl.liquid` – fünf davon senden das Ereignis selbst, damit Kopf-Zähler und
  Drawer nachziehen.
- `variant:update`: 16 Dateien (Farbauswahl, Größen, Leisten, Einfass-Konfigurator,
  Längenzuschnitt, Maß-Kaufangaben, `paket-auswahl`, Funnel-Events).
Ohne Anpassung bleiben nach der Migration Rechner, Zuschnitt, Mustergrenze, Kopf-Zähler und
Kaufmessung still stehen, **ohne Fehlermeldung**. Kein Guard erkennt das.

**3. Warenkorb und Sticky-Kaufleiste.**
`assets/sticky-add-to-cart.js` (5 Konflikte, 461 eigene Zeilen), `snippets/cart-products.liquid`
(3 Konflikte, 81 `tp-`-Bezüge), `assets/component-cart-items.js` (3), `assets/cart-drawer.js` (3),
`snippets/cart-summary.liquid` (2), `assets/cart-icon.js` (2), `snippets/cart-bubble.liquid` (2),
`blocks/_cart-summary.liquid`. Der Drawer ist in 4.x neu aufgebaut (`theme-drawer.js`,
`sections/cart-drawer-section.liquid`, `snippets/cart-drawer.liquid`). Hier sitzen Paketzeile,
Leisten-Paket, Checkout-Menge und Zuschnittangaben.

**4. Preisanzeige.**
`snippets/price.liquid` (449 eigene Zeilen, 2 Konflikte, 93 `tp-`-Bezüge; 12 Tests lesen die
Datei), `blocks/price.liquid` (1 Konflikt). €/m², Streichpreise, „−x % ggü. UVP“ und die
Black-Week-Anzeige hängen daran. Preislogik ist laut `AGENTS.md` eine kritische Änderung: Review
vor dem Merge.

### Mittel

**5. Kopf und Menü.** `sections/header.liquid` (konfliktfrei zusammenführbar, aber 389
Hersteller-Zeilen gegen 224 eigene), `blocks/_header-menu.liquid` (3), `snippets/header-drawer.liquid`
(543 eigene Zeilen, 1), `snippets/header-actions.liquid` (406 Hersteller-Zeilen, 2),
`snippets/mega-menu-list.liquid` (196 eigene), `assets/header-menu.js`, `assets/header-actions.js` (2),
`sections/header-group.json` (4). Betroffen: zweizeiliger Kopf, Kopf-Suche, Mega-Menü-Spalten.

**6. Kollektion, Filter, Produktkarte.** `sections/main-collection.liquid` (3),
`sections/product-list.liquid` (3, 117 `tp-`-Bezüge), `snippets/list-filter.liquid` (2),
`blocks/filters.liquid` (1, je rund 300 Zeilen auf beiden Seiten), `assets/facets.js` (2),
`snippets/product-card.liquid` (2), `snippets/card-gallery.liquid` (2),
`blocks/_product-card-gallery.liquid` (2), `sections/search-results.liquid` (1, 125 `tp-`-Bezüge).
Das vom Hersteller entfernte `product-title-truncation.js` ist bei uns noch eingebunden; ob die
gekürzten Kartentitel davon abhängen, ist **ungeprüft**.

**7. Produktseite.** `snippets/variant-main-picker.liquid` (3), `sections/product-information.liquid` (2),
`blocks/buy-buttons.liquid` (1, 352 Hersteller-Zeilen), `templates/product.json` (4),
`snippets/product-information-content.liquid` und die Galerie-Snippets (konfliktfrei, aber
338 bzw. 165 eigene Zeilen), `assets/product-form.js` (konfliktfrei, 761 Hersteller-Zeilen).

**8. Grundgerüst.** `layout/theme.liquid` (3), `assets/base.css` (2 Konflikte, 2 601
Hersteller-Zeilen gegen 107 eigene), `snippets/scripts.liquid` (Importmap: `@theme/product-title`
entfällt, vier Module neu), `config/settings_schema.json` (konfliktfrei, 568 Hersteller-Zeilen),
`snippets/fonts.liquid` (1), `snippets/theme-styles-variables.liquid`.

**9. Vorlagen und Sektionsgruppen.** 12 Vorlagen und 2 Gruppen mit Konflikten
(`templates/index.json`, `product.json`, `collection.json`, `sections/footer-group.json` …).
Unser Stand gilt; zu übernehmen sind nur neue Pflicht-Einstellungen des Herstellers.

### Niedrig

- 96 Kern-Dateien, die sich bei uns nur durch zwei Leerzeilen unterscheiden: Hersteller-Stand übernehmen.
- 72 unveränderte und 51 neue Hersteller-Dateien.
- Sprachdateien: 50 doppelt geändert, 10 mit Konflikt; `locales/de.json` hat 3 Konflikte,
  `de.schema.json` und `en.default.json` lassen sich konfliktfrei zusammenführen.
- Kern-Snippets, die eigene Bausteine direkt aufrufen: `spacing-style` (10×), `icon`, `gap-style`
  unverändert; `text` (4×), `resource-list`, `accordion-custom-component` vom Hersteller geändert,
  Parameter **ungeprüft**.

### Wo der Rechner hängt

`assets/tp-boden-rechner.js` und `tp-teppich-rechner.js` fragen fast nur eigene `data-`-Attribute
ab; an Kern-Elementen hängen eigene Skripte über `variant-picker` (8 Dateien),
`product-form-component` (4), `cart-drawer-component` (3), `cart-items-component` (2) – alle vier
gibt es in 4.1.3 weiter. Das Risiko für Rechner und Warenkorblogik liegt deshalb bei den
Ereignissen (Punkt 2) und den Warenkorb-Snippets (Punkt 3), nicht bei der Rechenlogik selbst.
Die Rechner werden nicht neu geschrieben.

## Reihenfolge

Jeder Schritt ist ein eigener PR. „Deploy“ heißt die normale Kette
(`workflow:doctor` → `workflow:preview` → `workflow:live`).

### Vorarbeiten auf 3.5.1 – einzeln deploybar, für Kunden unsichtbar

| Schritt | Inhalt | Rückweg | Test | Aufwand |
|---|---|---|---|---|
| **V1** Vergleichswerkzeug | Dreiwege-Vergleich als `npm run`-Befehl mit den beiden Hersteller-Commits, Ausgabe als Liste nach Risiko; kein Theme-Code | PR zurücknehmen, kein Deploy nötig | `npm run -s pruefen` | 0,5 Tage |
| **V2** Ereignis-Brücke | Ein kleiner Helfer, über den alle eigenen Skripte Warenkorb- und Varianten-Ereignisse empfangen und senden; er kennt alte und neue Namen. Auf 3.5.1 ändert sich am Verhalten nichts. Vorher klären: Aufbau der neuen Ereignisdaten (**ungeprüft**) | Revert-PR und Deploy | Desktop und 390 px: Rechner (Paket, Rollenware, Teppich), Längenzuschnitt, Einfass-Konfigurator, Mustergrenze, Unterlage-Vorschlag, Kopf-Zähler, Drawer; `sales:check` 6/6; Kaufmessung im Browser-Netzwerk prüfen | 1–1,5 Tage |
| **V3** Eigene Farben entkoppeln | Die 15 eigenen Schemata mit `color_scheme` und die zwei entfallenden Variablen auf die eigene Farbwelt (`snippets/tp-gestaltung.liquid`) umstellen. Zuerst zählen, welche eigenen Sektionen überhaupt ein anderes Schema als Standard tragen | Revert-PR und Deploy | `qa:visual` vorher/nachher auf allen 15 QA-Seiten, Desktop und 390 px; Sichtprüfung Startseite, Kategorie, Produktseite, Ratgeber | 1 Tag |
| **V4** Testlücken schließen | Siehe „Guards und Tests“: Ereignis-Test, Bildvergleich als Ausgangsbasis, axe auf drei Produktseiten, Lighthouse-Ausgangswert | PR zurücknehmen | `npm run -s pruefen` | 1 Tag |

V1 und V4 ändern nichts am Theme und können im Dezember laufen. V2 und V3 greifen in
Warenkorb und Darstellung ein und gehören nicht ins Weihnachtsgeschäft.

### Kernwechsel – ein Zweig, ein Wegwerf-Theme, ein Livegang

| Schritt | Inhalt | Rückweg | Test | Aufwand |
|---|---|---|---|---|
| **K1** Zusammenführen | Auf einem Migrationszweig: erst die 219 konfliktfreien Hersteller-Dateien (72 + 51 + 96), dann die 71 Konfliktdateien in der Reihenfolge Grundgerüst → Preis → Warenkorb → Produktseite → Kollektion → Kopf, zuletzt Sprachdateien. Zwischenhalt bei 4.0.0 ist möglich, aber nicht deploybar. Nur im Wegwerf-Theme (`workflow:scratch`) | Zweig verwerfen; live ist nichts geändert | nach jedem Block `npm run -s pruefen`, Theme Check gegen neue Baseline | 3–4 Tage |
| **K2** Farben umstellen | `settings_data.json` und die rund 480 `color_scheme`-Werte in den JSON-Dateien auf die Palette abbilden (Skript mit Gegenprobe), sechs Schemata → Palette plus Einzelfarben | wie K1 | `qa:visual` gegen die Basis aus V4, Seite für Seite | 1–1,5 Tage |
| **K3** Abnahme im Wegwerf-Theme | Voller `workflow:validate`, `sales:check` 6/6, Rechner- und Warenkorb-Durchlauf von Hand, axe, Lighthouse gegen Ausgangswert, Konsole ohne neue Fehler; Sichtprüfung durch den Inhaber | wie K1 | Desktop und 390 px: Startseite, je eine Kategorie Teppichboden/Vinyl/Teppiche, Produktseiten Rollenware, Klick-/Klebevinyl, Teppich nach Maß, Restrolle, Muster; Filter, Suche, Menü, Drawer, Warenkorb bis zur Kasse (ohne Kauf); Paket-/Verschnittrechner mit drei bekannten Rechenbeispielen | 1,5–2 Tage, Inhaber 2–3 Stunden |
| **K4** Livegang | Merge, Deploy an einem ruhigen Vormittag (Dienstag bis Donnerstag), danach den öffentlichen Shop ohne Preview-Parameter prüfen, Kaufmessung und Fehlermeldungen 48 Stunden beobachten | Das bisherige Live-Theme bleibt nach dem Wechsel unverändert als Preview liegen und wird bei Bedarf wieder veröffentlicht – **nur solange kein weiterer Deploy gelaufen ist.** Deshalb 7 Tage keine andere Theme-Änderung (E5) | wie K3 in Kurzform am Live-Shop, `theme:guard`, `live-theme.json` | 0,5 Tage |

Während K1–K4 laufen Theme-Änderungen auf `main` weiter gegen den Migrationszweig auf
(`AGENTS.md`, Punkt 6: fertige Arbeit auf ungemergten Branches). Entweder ruht das Theme in
dieser Zeit oder der Zweig wird täglich nachgezogen (E5).

### Nacharbeiten – wieder einzeln deploybar

| Schritt | Inhalt | Rückweg | Test | Aufwand |
|---|---|---|---|---|
| **N1** `aria-current` (w-312) | Liquid, JS und CSS der Galerie-Vorschaubilder zusammen umstellen | Revert-PR und Deploy | axe auf drei Produktseiten, Galerie per Tastatur, 390 px | 0,5 Tage |
| **N2** Aufräumen | Ereignis-Brücke auf die neuen Namen kürzen, Theme-Check-Baseline neu, `theme-regeln` und diese Datei aktualisieren, `lighthouse:messen` | Revert-PR | `npm run -s pruefen`, Rechner-Kurzdurchlauf | 0,5–1 Tag |
| **N3** Folgeversionen | Falls Ziel 4.1.3 bleibt: je Version ein eigener kleiner Wechsel mit V1 als Maßstab | je Schritt voriges Theme | wie K3 in Kurzform | je 0,5–1,5 Tage |

**Summe:** Vorarbeiten 3,5–4 Tage, Kernwechsel 6,5–8 Tage, Nacharbeiten 1–1,5 Tage (ohne N3) –
zusammen **11–15 Arbeitstage**. Die Schätzung beruht auf Dateizahlen und Konflikten, nicht auf
einem Probelauf; nach K1 ist sie belastbar.

## Guards und Tests

**Was absichert** (`npm run -s pruefen`, Skill `werkzeuge`):

- `liquid:guard`, `schema:guard`, `template:guard`: fangen verworfene Liquid-Dateien, fehlende
  Presets und kaputte Vorlagen – wichtig bei 71 von Hand zusammengeführten Dateien.
- `themecheck:guard` gegen `qa/theme-check-baseline.json`: zeigt neue Meldungen; die Baseline
  muss für 4.x neu gesetzt werden, sonst ist der Guard rot oder blind.
- `schrift:guard`, `bewertung:guard`, `compare:check`, `menu:guard`, `seo:check`.
- Tests: 157 der 207 Dateien unter `qa/tests/` lesen Theme-Dateien, am häufigsten
  `snippets/price.liquid` (12), `snippets/cart-summary.liquid` (10), `snippets/cart-products.liquid` (9),
  `blocks/paket-auswahl.liquid` (9), `layout/theme.liquid` (7), `blocks/filters.liquid` (7).
  Sie prüfen, dass eigene Eingriffe im Quelltext stehen – gut gegen verlorene Eingriffe beim Zusammenführen.
- Browser: `npm run qa` (15 Seiten, Desktop und Mobil, Konsole, Überlauf), `qa:visual`,
  `sales:check` (Warenkorb bis zur Kasse ohne Kauf), `lighthouse:messen`.

**Lücken:**

1. **Ereignisse:** kein Test prüft, dass ein Kern-Ereignis bei eigenen Skripten ankommt. Ein
   umbenanntes Ereignis lässt alle Quelltext-Tests grün. → V4: ein Browser-Test „Variante wählen
   und in den Warenkorb legen aktualisiert Rechner, Kopf-Zähler und Drawer“.
2. **Bildvergleich:** `qa:visual` liefert Belege, aber keinen automatischen Vorher/Nachher-Vergleich
   über die Farbumstellung. → V4: Ausgangsbilder festhalten, Vergleich in K2/K3 von Hand oder per Skript.
3. **Rechner im Browser:** die Rechenlogik ist getestet, der Weg „Rechner → Warenkorbzeile mit
   richtiger Menge und Paketangabe“ im echten Theme nur über `sales:check` in Teilen. → K3 von Hand
   mit drei festen Rechenbeispielen.
4. **Barrierefreiheit:** axe läuft nicht in `pruefen`. → V4/N1 gezielt auf drei Produktseiten.
5. **Quelltext-Tests binden an die alte Struktur:** Tests, die Zeilen in Kern-Dateien suchen,
   werden nach dem Zusammenführen teils rot, obwohl das Verhalten stimmt. Jeder rote Test ist
   einzeln zu klären, nie pauschal anzupassen.
6. **Kein Guard für die Hersteller-Basis:** nichts hält fest, auf welchem Hersteller-Commit das
   Theme steht. → V1.
7. **`workflow:doctor`** prüft weder Theme Check noch `schrift:guard` (bekannt); beim Kernwechsel
   beides vor der Preview von Hand.

## Entscheidungen für den Inhaber

| Nr. | Frage | Empfehlung |
|---|---|---|
| **E1** | Überhaupt migrieren? | Ja. Der Abstand wächst mit jeder Version um mehrere tausend Zeilen; Korrekturen an Warenkorb, Menü und Geschwindigkeit kommen nur noch für 4.x. Einen dringenden Grund für sofort gibt es nicht. |
| **E2** | Ziel 4.1.3 oder neueste 4.x? | Neueste 4.x zum Startzeitpunkt. Der schwere Teil (4.0.0) ist derselbe; 4.1.4–4.4.0 beheben Fehler in genau den Bereichen, die wir anfassen. |
| **E3** | Wann? | V1 und V4 ab 02.12.2026 (nach dem Black-Week-Rückweg vom 01.12.). V2 und V3 ab 04.01.2027. Kernwechsel live zwischen Mitte Januar und Mitte Februar 2027, nicht vor einem Wochenende und nicht in einer Aktionswoche. **Entschieden (Benutzer im Chat, 10.11.2026):** Migration erst Mitte Januar bis Februar 2027. Eingeplant: Vorarbeiten V1–V4 ab 04.01.2027, Kernwechsel danach; im Dezember läuft nichts. Damit ist auch E1 (migrieren: ja) beantwortet; E2 und E4–E7 sind vor dem Start zu klären. |
| **E4** | Darf die umgestellte `settings_data.json` einmalig gezielt auf das Preview-Theme gebracht werden (Ausnahme von „nie von Hand ins Preview-Theme“)? | Ja, als einmaliger, protokollierter Schritt in K4; ohne sie funktioniert die Farbumstellung nicht. |
| **E5** | Theme-Ruhe: keine anderen Theme-Änderungen während K1–K4 (etwa zwei Wochen) und sieben Tage nach dem Livegang? | Ja. Sonst läuft der Zweig auseinander, und der Rückweg auf das alte Theme geht mit dem nächsten Deploy verloren. Produktdaten, Preise und Dashboard sind nicht betroffen. |
| **E6** | Farben: die sechs heutigen Schemata 1:1 nachbilden oder die Gelegenheit für eine Bereinigung nutzen? | 1:1 nachbilden. Jede optische Änderung erschwert den Vorher/Nachher-Vergleich. |
| **E7** | Neue 4.x-Funktionen einschalten (Produkt-Pflichthinweise, umsortierbarer Blogbeitrag)? | Vorerst nicht; nach der Migration einzeln entscheiden. |

### Entschieden am 22.12.2026 (Benutzer im Chat, E2 und E4–E7: „Ja, wie empfohlen“)

Diese Fassung gilt, wo sie von der Tabelle oben oder den Schritten K1–K4 abweicht. Umgestellt ist damit noch nichts.

| Nr. | Entscheidung |
|---|---|
| **E2** | Neueste 4.x zum Start von K1 (am 22.12. ist das 4.5.1 vom 14.12.2026), danach einfrieren: Neuere Versionen warten bis nach dem Livegang. |
| **E3** (Termin) | Livegang K4 Dienstag bis Donnerstag, **02. bis 04.02.2027**, nach dem Ende der Winterschluss-Aktion (07. bis 31.01.). Ausweichtermin 09. bis 11.02. Start der Vorarbeiten bleibt der 04.01.2027. |
| **E4** | `settings_data.json` darf in K4 **einmal** gezielt hochgeladen werden: vorher beide Fassungen (Live und Preview) sichern und vergleichen, danach den Live-Shop ohne Preview-Parameter prüfen, Schritt protokollieren. Keine Ausnahme darüber hinaus. |
| **E5** | Kern-Ruhe statt voller Theme-Ruhe: Von K1 bis sieben Tage nach dem Livegang (etwa vier Wochen) ruhen **alle** Hersteller-Kern-Dateien, nicht nur die von uns geänderten (Liste kommt aus V1). Eigene `tp-`Dateien laufen weiter und werden täglich in den Migrationszweig gezogen. In den **sieben Tagen nach dem Livegang gar kein Theme-Deploy**, außer im Notfall, sonst ist der Rückweg weg. |
| **E6** | Farben 1:1 nachbilden, Aufräumen später als eigener Auftrag. |
| **E7** | Alle neuen Funktionen bleiben aus und werden nach dem Livegang einzeln entschieden. In K1 in den Produktvorlagen ausdrücklich `show_physical_stores: false` setzen: 4.5.0 zeigt sonst von selbst Läden mit Bestand. |

**Was sich seit dem Plan geändert hat** (nachgerechnet am 22.12.2026 auf `291f3ea61`):

- Neueste Version ist 4.5.1, nicht 4.4.0. 4.1.3 → 4.5.1: 223 Dateien, +7 013 / −2 919 Zeilen.
- Konfliktdateien bei Ziel 4.5.1: 91 plus 10 Sprachdateien (Ziel 4.1.3 heute: 74 plus 10; im Plan 71 plus 10).
- 68 Hersteller-Kern-Dateien sind bei uns seit dem 10.11. weiter geändert worden.
- `config/settings_data.json` enthält **sieben** Farbschemata (eines unbenutzt), nicht sechs. K2 muss alle sieben abbilden; in `templates` und `sections` stehen 570 `color_scheme`-Werte in 93 Dateien.
- `snippets/fonts.liquid` hat der Hersteller nach 4.1.3 ebenfalls entfernt; bei uns ist sie geändert und in `layout/theme.liquid` und `layout/password.liquid` eingebunden.
- Schritt N1 (`aria-current` in der Galerie, w-312) ist seit dem 05.12.2026 erledigt.

## Stand 24.12.2026 bis zum Start

Erhoben am 24.12.2026 auf `origin/main` `053d483dc`, verglichen mit dem Planstand `503c16d71` (22.12., 12:23 Uhr).
Basis ist unverändert Horizon **3.5.1** (`theme_version` in `config/settings_schema.json`), Ziel **4.5.1**
(Hersteller-Commit `82b0e07`, am 24.12. weiter die neueste Version).

### Kalender

Am 04.01. wird nichts umgestellt, es beginnen nur die Vorarbeiten.

| Datum | Was |
|---|---|
| ab 29.12. | frühester Termin laut PR-Titel: #3343, #3386, #3518 |
| ab 30.12. | frühester Termin laut PR-Titel: #3382, #3474 |
| Mo 04.01. | Start V1 und V4, Hinweis auf die Kern-Ruhe in `AGENTS.md` und Skill `theme-regeln` (V6); Tabelle unten neu erheben |
| Mi 06.01. | letzter Tag, um V2 vorab live zu stellen, sonst erst mit dem Kernwechsel |
| 07. bis 31.01. | Winterschluss-Aktion, nichts am Kaufweg |
| Fr 15.01. | V3 und V5 fertig; jeder offene PR mit Kern-Dateien ist gemergt oder zurückgestellt |
| Mo 18.01. | Kern-Ruhe beginnt, V1 erneut laufen lassen, Start K1 |
| Mi 27.01. | Deploy-Probe KP bestanden, Weg für den Rückweg festgelegt |
| Fr 29.01. | Entscheid Termin oder Ausweichtermin; E11 bis E13 beantwortet |
| 02. bis 04.02. | Livegang K4 (Ausweichtermin 09. bis 11.02.) |

### Kern-Dateien, die seit dem Planstand geändert wurden

20 Dateien, davon eine neu in der Liste der geänderten Kern-Dateien (`assets/product-card.js`): jetzt **116** statt 115,
weiter 71 mit Textkonflikt; dazu unverändert 50 Sprachdateien, 10 mit Konflikt. Konflikte = Textkonflikte mit 4.5.1, Planstand → 24.12.

| Datei | Konflikte | Commits |
|---|---|---|
| `assets/component-cart-items.js` | **7 → 9** | `6a33c31a8`, `6b96cce82` |
| `assets/facets.js` | 2 → 2 | `f8bc257a2` |
| `assets/header-menu.js` | **3 → 5** | `f00c1a635`, `5a27955eb` |
| `assets/paginated-list.js` | **3 → 4** | `3a6375bb4`, `e82879323` |
| `assets/predictive-search.js` | 1 → 1 | `714ce4261` |
| `assets/product-card.js` (neu) | 0 | `e82879323` |
| `assets/product-form.js` | 0 → 0, danach Syntaxfehler (S1) | `6a33c31a8`, `6b96cce82` |
| `assets/sticky-add-to-cart.js` | 8 → 8 | `0f6080708`, `9dbd74541` |
| `blocks/filters.liquid` | 1 → 1 | `f8bc257a2` |
| `config/settings_schema.json` | 0 → 0 | `2574424e5` |
| `sections/header-group.json` | 4 → 4 | `2fbe5f8ae`, `ffdf98ff0` |
| `snippets/card-gallery.liquid` | 3 → 3 | `963c286fe` |
| `snippets/cart-products.liquid` | 11 → 11 | `2574424e5` |
| `snippets/cart-summary.liquid` | 2 → 2 | `4fc935b3c` |
| `snippets/filter-remove-buttons.liquid` | 0 → 0 | `f8bc257a2` |
| `snippets/mega-menu-list.liquid` | 2 → 2 | `93128ea2d`, `55b6217ba` |
| `snippets/meta-tags.liquid` | 0 → 0 | `e9186ba46`, `c725c8857`, `18bf30aa4`, `b84ae8c79` |
| `snippets/price-filter.liquid` | 0 → 0 | `55b6217ba` |
| `snippets/sorting.liquid` | 3 → 3 | `8ea078be7` |
| `templates/index.json` | 3 → 3 | `f8bc257a2`, `4fc935b3c`, `2574424e5`, `2ad26eb59` |

Gleiche Konfliktzahl heißt nicht gleicher Inhalt. Für die fünf Skripte, deren neue Korrekturen die alte Anweisung
gelöscht hätte, ist Anhang A des Umstellungsplans ergänzt.

### Offene PRs mit Kern-Dateien

Stand 24.12.2026, alle Entwürfe, alle einzeln konfliktfrei gegen `main`.

| PR | Kern-Dateien | Abhängigkeit zur Migration |
|---|---|---|
| #3301 | `layout/theme.liquid` | Gestaltungsentwurf wie #3363, es gilt E9 |
| #3343 | `assets/sticky-add-to-cart.js` | frühestens 29.12. |
| #3363 | `layout/theme.liquid`, `config/settings_schema.json`, `templates/index.json`, `templates/collection.json` | E9: bis 15.01. live oder erst ab Mitte Februar |
| #3382 | `blocks/filters.liquid`, `sections/main-collection.liquid` | frühestens 30.12. |
| #3386 | `assets/component-cart-items.js`, `snippets/cart-products.liquid`, `snippets/cart-summary.liquid`, `snippets/tax-info.liquid` | frühestens 29.12. |
| #3483 | `assets/component-cart-items.js`, `assets/product-form.js`, `snippets/scripts.liquid`, 31 Sprachdateien | Empfehlung, nicht entschieden: zurückstellen und nach der Migration auf 4.x neu bauen. Mit ihm steigt `product-form.js` von 0 auf 2 Konflikte; laut PR sind zwei P2 offen und das Rundenlimit ist erreicht |
| #3492 | `assets/cart-drawer.js` | Konflikte 3 → 4. Der Eingriff arbeitet mit dem Verlaufseintrag der Schublade, den 4.5.1 nicht mehr schreibt: beim Kernwechsel nicht übernehmen, sondern Bandfarbe nach „Zurück“ testen |
| #3515 | `snippets/product-information-content.liquid` | vor dem 15.01., Konfliktzahl bleibt 2 |

#3489 ändert keine Kern-Datei im Code, aber 31 Sprachdateien.

### Rückweg-Probe: offen

Der Rückweg ist im Umstellungsplan beschrieben, aber noch nie geprobt. Der dort genannte Befehl lässt sich nicht gefahrlos
durchspielen, Einzelheiten und die zwei möglichen Wege stehen dort unter „Probe KP“, Schritt 4. Muss bis zum 27.01. geklärt sein.

## Ungeprüft

- Es wurde **nichts zusammengeführt, gebaut oder im Browser getestet**. Konfliktzahlen stammen
  aus `git merge-file`; ob konfliktfreie Dateien nach dem Zusammenführen richtig arbeiten, ist offen.
- Aufbau der neuen Ereignisdaten (`shopify:cart:lines-update`, `shopify:product:select`) im
  Vergleich zu dem, was eigene Skripte aus `event.detail` lesen.
- Ob das Theme-Update im Shopify-Admin die Farbeinstellungen selbst umstellt und ob es bei einem
  Theme mit so vielen Code-Eingriffen überhaupt angeboten wird.
- Wie Shopify beim Push auf verwaiste `color_scheme`-Werte in JSON-Vorlagen reagiert.
- Apps und App-Einbettungen (Bewertungen, Kaufmessung, Einwilligung, das stillgelegte
  Mega-Menü-Embed) unter 4.x; Wirkung des vom CDN geladenen Moduls `@shopify/events` auf die Einwilligung.
- Theme-Check-Ergebnis und Lighthouse-Werte unter 4.x.
- Inhalt der Konflikte in den Vorlagen und in den 48 Sprachdateien außer Deutsch und Englisch.
- Konflikte unseres Codes mit 4.1.4–4.4.0 (nur der Umfang beim Hersteller ist gemessen).
- Parameter der vom Hersteller geänderten Kern-Snippets `text`, `resource-list`,
  `accordion-custom-component`, die eigene Bausteine aufrufen.
- Ob die gekürzten Kartentitel vom entfernten `product-title-truncation.js` abhängen.
- Wie stark das Weihnachtsgeschäft im Shop tatsächlich ist; die Terminempfehlung nimmt es als
  gegeben an und stützt sich nicht auf Umsatzzahlen.

## Nachtrag 17.12.2026: Kern-Dateien seit dem Plan weiter verändert

> Überholt: Welche Kern-Dateien wir geändert haben, steht vollständig in Anhang A des Umstellungsplans, die Änderungen seither oben unter „Stand 24.12.2026“.

Stand `origin/main` gegen `63ff8fd3` (Basis des Plans): **71 Dateien** in `assets blocks sections snippets layout config`
ohne `tp-` im Namen sind seither geändert worden (Befehl: `git diff --name-only 63ff8fd3 origin/main -- assets blocks sections snippets layout config | grep -v tp-`).
Das ist eine Obergrenze für neue Doppeländerungen: Eigene Dateien ohne `tp-`-Präfix (z. B. `b2b-struktur`, `hero_split`,
`teppichboden-verlegen`, `live-chat-widget`, `final-cta`, `paket-auswahl`) sind darin mitgezählt, ob eine Datei im Hersteller-Kern liegt, ist **nicht geprüft**.
Folge für Schritt V1 (Vergleichswerkzeug): vor dem Start neu rechnen; die Zahl „128 echte Doppeländerungen“ ist veraltet.
Abweichungen nach Größe und Risiko je Punkt: `docs/weiterentwicklung/horizon-migration-vorbereitung.md` (zählt seit dem älteren Basis-Commit `eb5a5dc8`).

- `assets/base.css`
- `assets/cart-drawer.js`
- `assets/live-chat-widget.css`
- `assets/live-chat-widget.js`
- `assets/media-gallery.js`
- `assets/paginated-list.js`
- `assets/predictive-search.js`
- `assets/slideshow.js`
- `assets/sticky-add-to-cart.js`
- `assets/zoom-dialog.js`
- `blocks/_cart-summary.liquid`
- `blocks/_header-menu.liquid`
- `blocks/_hotspot-product.liquid`
- `blocks/_product-card-gallery.liquid`
- `blocks/_product-details.liquid`
- `blocks/_product-list-button.liquid`
- `blocks/_product-media-gallery.liquid`
- `blocks/buy-buttons.liquid`
- `blocks/color-swatch-picker.liquid`
- `blocks/filters.liquid`
- `blocks/paket-auswahl.liquid`
- `blocks/price.liquid`
- `blocks/price_custom.liquid`
- `config/settings_data.json`
- `config/settings_schema.json`
- `layout/theme.liquid`
- `sections/b2b-struktur.liquid`
- `sections/contact-form.liquid`
- `sections/featured-product-information.liquid`
- `sections/final-cta.liquid`
- `sections/footer-group.json`
- `sections/footer.liquid`
- `sections/header-group.json`
- `sections/header.liquid`
- `sections/hero_split.liquid`
- `sections/main-404.liquid`
- `sections/main-cart.liquid`
- `sections/main-collection.liquid`
- `sections/product-information.liquid`
- `sections/product-list.liquid`
- `sections/product-recommendations.liquid`
- `sections/search-header.liquid`
- `sections/search-results.liquid`
- `sections/teppichboden-verlegen.liquid`
- `sections/vinylboden-verlegen.liquid`
- `snippets/card-gallery.liquid`
- `snippets/cart-products.liquid`
- `snippets/cart-summary.liquid`
- `snippets/fonts.liquid`
- `snippets/header-actions.liquid`
- `snippets/header-drawer.liquid`
- `snippets/list-filter.liquid`
- `snippets/live-chat-widget.liquid`
- `snippets/meta-tags.liquid`
- `snippets/predictive-search-empty-state.liquid`
- `snippets/predictive-search-products-list.liquid`
- `snippets/predictive-search-resource-carousel.liquid`
- `snippets/price.liquid`
- `snippets/product-card.liquid`
- `snippets/product-grid.liquid`
- `snippets/product-information-content.liquid`
- `snippets/product-media-gallery-content-styles.liquid`
- `snippets/product-media-gallery-content.liquid`
- `snippets/quantity-selector.liquid`
- `snippets/scripts.liquid`
- `snippets/search-modal.liquid`
- `snippets/slideshow-controls.liquid`
- `snippets/slideshow.liquid`
- `snippets/sorting.liquid`
- `snippets/theme-styles-variables.liquid`
- `snippets/variant-main-picker.liquid`
