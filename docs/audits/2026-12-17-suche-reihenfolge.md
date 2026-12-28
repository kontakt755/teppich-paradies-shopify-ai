# Suche: Reihenfolge der Treffer (velours & Co.) – 2026-12-17

Nur lesend. Quelle: öffentliche Suche `https://www.teppich-paradies.net/search?q=<begriff>&options[prefix]=last`
(curl, ohne Anmeldung, 17.12.2026), Produktdaten über `/products/<handle>.js`, Quelltext
`sections/search-results.liquid`, `snippets/tp-suche-thema.liquid`, `blocks/tp-card-title.liquid`,
`templates/search.json`.

## Messung Seite 1 (24 Karten, Art aus dem Handle)

| Begriff | Treffer | Seite 1 | erste Meterware (Teppichboden) |
|---|---|---|---|
| velours | 284 | 20 nach Maß, 2 Meterware | Platz 10 (Mimosa) |
| schlinge | 196 | 20 nach Maß, 2 Meterware, dazu Hinweis „keine genauen Treffer" | Platz 13 |
| hochflor | 259 | 22 Fertigteppiche | keine |
| vinyl | 1002 | 22 Rollenvinyl | – |
| läufer | 99 | 8 Kokos-/Sisalläufer nach Maß, 7 Sauberlauf, 7 Meterware | Platz 11 |
| grau | 1000 | 19 Vinyl, 3 nach Maß | keine |
| filz | 45 | 16 Fertigteppiche/Fliesen, 4 JAB nach Maß | Platz 17 |
| nadelfilz | 44 | 16 Meterware | Platz 1 (passt) |

velours Platz 1–9: Velluna, Velutia, Vorwerk Bingo, Velory, **Cocora Kokosmatte Extra Velours** (Typ Sauberlauf),
Halina, Vorwerk Romance, Ornata, JAB Velvet – alle Typ „Teppich nach Maß" außer der Kokosmatte.

## Wie die Reihenfolge entsteht

1. **Shopify-Relevanz, nicht das Theme.** Die Seite läuft mit `sort_by=relevance` (Standard). Das Theme
   sortiert nicht um; einzige Ausnahme ist `snippets/tp-suche-thema` (feste Themen: Teppichunterlage,
   Teppichläufer/Flurläufer, Auslegware, Teppichreste) – greift für keinen der 8 Begriffe
   („läufer" allein steht nicht in der Liste, nur „teppichlaufer", „flurlaufer" …).
2. **Kein Treffer trägt „velours" in Titel, Typ oder Tags.** Velluna: Titel „Velluna Kettelteppich nach Maß",
   Typ „Teppich nach Maß", Tags `gekettelt, teppich-nach-mass, velluna`, „velours" 1× im Text (201 Wörter).
   Mimosa Teppichboden: 10 Tags ohne „velours", 3× im Text (70 Wörter). Nach reiner Wortzählung müsste die
   Meterware vorn stehen. Die Rangfolge kommt also aus Shopifys semantischer Suche (Kommentar in
   `search-results.liquid`: sie liefert für jeden Begriff Treffer); auffällig: 5 von 9 Namen beginnen mit
   „Vel…" (Velluna, Velutia, Velory, Velvet). Produkt-Boosts in Search & Discovery konnten ohne Admin nicht
   geprüft werden (offen).
3. **Filter „Arten" hilft nicht:** Er speist sich aus `custom.arten`; bei velours bietet er nur Kleber,
   Teppichfliesen, Webteppich, Wolle – weder „Teppichboden" noch „Teppich nach Maß" (Metafeld dort leer).
   Ein Produkttyp-Filter ist nicht aktiv: `filter.p.product_type=Teppichboden` wird ignoriert (282 Treffer,
   gleiche Reihenfolge).
4. **Karten sagen nicht „nach Maß":** `blocks/tp-card-title.liquid` kürzt den Namen auf „Velluna" und
   schreibt die Zeile „Gekettelt · nach Maß" darüber – aber `templates/search.json` setzt
   `"masstepich_linie": false` (Entscheidung 04.12. „wiederholt nur die Seite", gilt für die Kategorie
   Teppich nach Maß, wurde in alle Vorlagen inkl. Suche übernommen). Live-Karte zeigt nur
   „Velluna · Polyamid · Velours · 4 mm Flor · ab 154,60 € z. B. 80 × 150 cm, inkl. Kettelung".

## Vorschlag (kleinste belegte Maßnahmen, nichts umgesetzt)

**A – Plakette/Zeile „Gekettelt · nach Maß" nur in der Suche wieder an (1 Zeile).** Vorhandene Funktion,
kein neuer Code; in der Suche wiederholt sie nichts, sie trennt Maßteppich von Meterware.

```diff
--- a/templates/search.json
+++ b/templates/search.json
@@ product_title_j7qXTx settings
-                "masstepich_linie": false
+                "masstepich_linie": true
```
(Wortlaut ist für Kunden sichtbar → Ja des Inhabers, gebündelte Frage.)

**B – Suchthemen für Florarten (Reihenfolge).** Gleiches Muster wie „auslegware": Kategorie-Zeile oben,
bis zu 8 lieferbare Produkte der ersten Kategorie zuerst (nur Seite 1, ohne Filter/Sortierung).
Zielkategorien existieren und enthalten nur Typ Teppichboden: `teppichboden-velours` (139),
`teppichboden-schlinge` (131), `teppichboden-hochflor` (52). Maßteppich bleibt als zweite Kategorie verlinkt.

```diff
--- a/snippets/tp-suche-thema.liquid
+++ b/snippets/tp-suche-thema.liquid
@@ nach der Regel "auslegware"
+  # Florarten (Audit 2026-12-17): Shopify stellte Masteppiche vor die Meterware
+  unless tp_st_text contains 'kokos' or tp_st_text contains 'nach mass'
+    if tp_st_text contains 'velours'
+      assign tp_st_kategorien = 'teppichboden-velours,teppich-nach-mass'
+    elsif tp_st_text contains 'schlinge'
+      assign tp_st_kategorien = 'teppichboden-schlinge,teppich-nach-mass'
+    elsif tp_st_text contains 'hochflor'
+      assign tp_st_kategorien = 'teppichboden-hochflor,teppiche'
+    endif
+  endunless
```
Nebeneffekt (gewollt): bei „schlinge" entfällt der irreführende Hinweis „keine genauen Treffer"
(`tp_sr_unsicher` wird nur ohne Thema-Kategorie gezeigt). Gilt auch in der Schnellsuche
(`snippets/tp-suche-ergebnisse`). Vor Umsetzung Handle `teppiche` prüfen; „hochflor" ist mehrdeutig
(Fertigteppich vs. Meterware) – dort genügt evtl. nur die Kategorie-Zeile.

**C – Produkttyp-Filter** (Search & Discovery → Filter → „Produkttyp"): kein Code, aber Shop-Einstellung;
zeigt „Teppich nach Maß / Teppichboden / Sauberlauf" zum Eingrenzen. Ergänzung, ändert die Reihenfolge nicht.

Nicht empfohlen: `laufer` allein als Thema (trifft „Sauberläufer"); Metafeld `custom.arten` für
Teppichboden/Maßteppich nachtragen (Massendaten, größer als nötig).

## Tests vor Umsetzung
`npm run -s pruefen`; Arbeitstheme: Suche velours/schlinge/hochflor/kokosmatte velours/velours nach maß,
Handy 390 px und Desktop 1440 px; Schnellsuche-Dropdown.
