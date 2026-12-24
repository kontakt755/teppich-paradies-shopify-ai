# Horizon-4.x-Vorbereitung (Stand 17.12.2026, `main` 9123f9317)

> **Überholt, nur noch Beleg.** Gearbeitet wird nach [horizon-umstellungsplan-2027-01.md](horizon-umstellungsplan-2027-01.md);
> aktueller Stand in [horizon-migration.md](horizon-migration.md#stand-24122026-bis-zum-start). Zahlen hier sind vom 17.12.2026.

Nur lesende Bestandsaufnahme zu Issue #2088 (Start 04.01.2027). Nichts migriert, nichts deployt.
Den Plan (Dreiwege-Vergleich, Schritte V1–K4, Aufwand, Entscheidungen E1–E7) liefert
`docs/weiterentwicklung/horizon-migration.md`; diese Datei prüft ihn gegen den heutigen Stand
und fasst Abweichungen, aufgeschobene Punkte und Risiko je Punkt zusammen.

## Ausgangslage heute

- Theme-Version unverändert **3.5.1** (`config/settings_schema.json`); Basis-Commit `eb5a5dc8`.
- Eigene Dateien mit Präfix `tp-`/`_tp-` (zählen nicht als Abweichung): assets 116, blocks 74, sections 75, snippets 224.
- Seit dem Basis-Commit gegenüber `main` in `assets blocks sections snippets layout config templates`, ohne `tp-`-Dateien:
  - 65 neu (A, eigene Dateien ohne Präfix)
  - 5 gelöscht (D)
  - 144 geändert (M) = Abweichung vom Kern oder von früheren eigenen Dateien
  - 1 umbenannt (R061)
  - 1 umbenannt (R084)
- Der Dreiwege-Vergleich im Plan (Basis 3.5.1 / unser Stand / 4.1.3) kam auf 128 echte Doppeländerungen
  und 71 Dateien mit Textkonflikt. Diese Zahlen sind überholt und in V1 neu zu rechnen: Seit dem Plan
  (`63ff8fd3`) haben sich weitere Dateien geändert, Liste im Nachtrag von `horizon-migration.md`. Die Zahlen oben
  zählen dagegen seit dem älteren Basis-Commit `eb5a5dc8`; sie sind eine grobe Gegenprobe aus
  der Git-Historie, ohne Hersteller-Repository.

## Abweichungen vom Kern nach Größe (Zeilenänderung seit Basis, ohne `tp-`)

Die größten sind die teuersten beim Zusammenführen:

| Änderungen | Datei | Kern oder eigene Datei |
|---:|---|---|
| 1747 | `templates/index.json` | Kern |
| 1503 | `templates/collection.teppichboden-marke.json` | eigene (ohne Präfix) |
| 1433 | `templates/collection.teppiche.json` | eigene (ohne Präfix) |
| 1317 | `templates/collection.teppichboden-sisal.json` | eigene (ohne Präfix) |
| 1317 | `templates/collection.teppichboden-mittelflor.json` | eigene (ohne Präfix) |
| 1186 | `templates/collection.teppichboden-buero-gewerbe.json` | eigene (ohne Präfix) |
| 1106 | `templates/collection.teppichboden-nadelvlies.json` | eigene (ohne Präfix) |
| 1045 | `blocks/paket-auswahl.liquid` | eigene (ohne Präfix) |
| 919 | `templates/collection.teppiche-reihen.json` | eigene (ohne Präfix) |
| 838 | `assets/sticky-add-to-cart.js` | Kern |
| 712 | `templates/product.laeufer-nach-mass.json` | eigene (ohne Präfix) |
| 695 | `templates/product.treppenkante-nach-mass.json` | eigene (ohne Präfix) |
| 686 | `templates/product.zubehoer.json` | eigene (ohne Präfix) |
| 677 | `templates/collection.zubehoer.json` | eigene (ohne Präfix) |
| 672 | `templates/product.einfassung.json` | eigene (ohne Präfix) |
| 661 | `sections/treppenverlegun.liquid` | eigene (ohne Präfix) |
| 660 | `blocks/color-swatch-picker.liquid` | eigene (ohne Präfix) |
| 640 | `templates/collection.teppichboden.json` | eigene (ohne Präfix) |
| 621 | `sections/header-group.json` | Kern |
| 605 | `templates/product.rolle.json` | eigene (ohne Präfix) |
| 598 | `templates/product.fliese.json` | eigene (ohne Präfix) |
| 580 | `sections/contact-form.liquid` | eigene (ohne Präfix) |
| 574 | `templates/product.teppich.json` | eigene (ohne Präfix) |
| 553 | `templates/product.rolle-anfrage.json` | eigene (ohne Präfix) |
| 545 | `snippets/header-drawer.liquid` | Kern |
| 535 | `snippets/cart-products.liquid` | Kern |
| 523 | `templates/product.wohnteppich.json` | eigene (ohne Präfix) |
| 499 | `snippets/meta-tags.liquid` | Kern |
| 496 | `sections/carrousell_custom.liquid` | eigene (ohne Präfix), inzwischen gelöscht |
| 476 | `templates/collection.teppichboden-wolle.json` | eigene (ohne Präfix) |

Eigene Dateien ohne Präfix (z. B. `blocks/paket-auswahl.liquid`, `blocks/color-swatch-picker.liquid`,
`sections/treppenverlegun.liquid`, `blocks/ai_gen_block_*`) kennt der Hersteller nicht; sie bleiben,
hängen aber an Kern-Mechanik (Ereignisse, Farbschemata, Kern-Snippets).

## Aufgeschobene Kernpunkte und Risiko

| Punkt | Aufgeschoben seit / bis | Risiko | Warum |
|---|---|---|---|
| Farbschemata → Farbpalette (4.0.0) | Migration | **hoch** | ~480 `color_scheme`-Werte in 80 JSON-Dateien, 15 eigene `tp-`-Schemata, `settings_data.json` nicht im Push (E4) |
| `cart:update` / `variant:update` / `discount:update` entfallen | Migration | **hoch** | Rechner, Zuschnitt, Mustergrenze, Kopf-Zähler, Kaufmessung stehen still **ohne Fehlermeldung**; kein Guard erkennt es |
| Warenkorb-Drawer und Sticky-Kaufleiste neu (4.0.0) | Migration | **hoch** | `sticky-add-to-cart.js` (838 geänderte Zeilen), `cart-products`, `cart-summary` tragen Paketzeile, Leisten-Paket, Zuschnitt |
| Preisanzeige `snippets/price.liquid` | Migration | **hoch** | €/m², Streichpreise, UVP-Prozent; kritische Änderung (Review) |
| Galerie-Vorschau `aria-selected` → `aria-current` (w-312) | im Code erledigt 05.12.2026 | niedrig | beim Kernwechsel erhalten: 4.5.1 setzt weiter `aria-selected`; Liquid, JS, CSS zusammen |
| Kopf, Menü, Mega-Menü | Migration | mittel | `header-drawer` 545, `header-group.json` 621 eigene Zeilen |
| Kollektion, Filter, Karte | Migration | mittel | `product-list`, `search-results`, `product-card`, `list-filter`; `product-title-truncation.js` entfällt im Kern, Abhängigkeit ungeprüft |
| Produktseite | Migration | mittel | `product-information`, `buy-buttons`, `variant-main-picker`, `product-form.js` |
| Grundgerüst (`base.css`, `theme.liquid`, `scripts.liquid`) | Migration | mittel | Importmap ändert sich, `color-schemes`-Snippet entfällt |
| Vorlagen, Sprachdateien | Migration | niedrig | unser Stand gilt; 10 Sprachdateien mit Konflikt |

## Heute prüfbar, ohne zu migrieren (Ergänzung zu V1/V4)

1. Hersteller-Commits `45c7db5` (3.5.1) und Ziel-Commit holen und V1 bauen: ohne Werkzeug bleibt jede Zahl hier eine Schätzung.
2. Eigene Dateien, die Kern-Ereignisse hören oder senden (heute 31 Dateien), per `grep -rln "cart:update\|variant:update\|discount:update" assets blocks snippets sections` listen und als Checkliste für V2 verwenden.
3. Entscheidungen E1–E7 sind gefallen (22.12.2026), siehe `horizon-migration.md`, Abschnitt „Entschieden am 22.12.2026“.

## Ungeprüft

Alles, was der Plan unter „Ungeprüft“ nennt, gilt weiter. Neu: Die Git-Gegenprobe oben unterscheidet nicht zwischen
Eingriffen in Kern-Dateien und reinen Leerzeilen-Änderungen (laut Plan 96 Dateien).
