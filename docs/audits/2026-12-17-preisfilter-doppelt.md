# Kategorie: zwei Preisfilter nebeneinander (Rundgang-Befund 8) – 2026-12-17

Nur Analyse und Vorschlag, nichts umgesetzt. Quelle: Quelltext (`main`, 17.12.2026), Beleg des Befunds
`docs/audits/2026-12-17-rundgang.md` (Befund 7 der Kategorie, `kategorie-1440-0.png`).

## Befund

Beide Filter lesen **dieselbe Datenquelle**, das Produkt-Metafeld `custom.meterpreis_bereich`
(Search-&-Discovery-Filter „Preis je m²"):

| Ebene | Datei | Was sie zeigt |
|---|---|---|
| Kacheln „Preiswert / Komfort / Gehoben / Premium / Exklusiv" | `sections/tp-preisklassen.liquid`, Definition `snippets/tp-preisklassen-def.liquid` | 5 Klassen, jede bündelt 1–2 Bereiche |
| Seitenfilter „Preis je m²" | `blocks/filters.liquid`, Sichtbarkeit `snippets/tp-filter-sichtbar.liquid` | die 7 Rohwerte: unter 30 · 30–40 · 40–60 · 60–80 · 80–100 · 100–150 · ab 150 |

Die Grenzen widersprechen sich also nicht, sie sind nur feiner: „Preiswert (bis 40)" = „unter 30" + „30 bis 40",
„Exklusiv (ab 100)" = „100 bis 150" + „ab 150" (`tp-preisklassen-def.liquid`, Zeilen 14–18). Für Kunden wirkt es
trotzdem wie zwei Filter mit unterschiedlichen Stufen. Ein Klick auf eine Kachel setzt die Bereiche im
Seitenfilter (ODER-Verknüpfung); beide zeigen dann denselben Zustand.

Kein Preisfilter nach Variantenpreis daneben: `tp-preisfilter-versteckt.liquid` blendet Shopifys Standard-Preis in
allen Teppichboden-Kollektionen schon aus. Die Doppelung betrifft nur Kacheln + „Preis je m²".

## Vorschlag (kleinste Änderung, keine Produktdaten, kein Preis)

**Seitenfilter „Preis je m²" ausblenden, solange die Kacheln da sind und kein Wert gesetzt ist.**
Gleiches Muster wie die Zubehör-Regel in `snippets/tp-filter-sichtbar.liquid` (Zeile ~52): gesetzte Werte bleiben
zum Abwählen sichtbar, sonst entfällt die Gruppe.

```diff
--- a/snippets/tp-filter-sichtbar.liquid
+++ b/snippets/tp-filter-sichtbar.liquid
@@ vor "Zubehoer-Uebersicht (Aufgabe 3026)"
+  # Doppelung Kacheln/Seitenfilter (Audit 2026-12-17, Befund 8): wo die Preisklassen-Kacheln stehen,
+  # waehlt man das Budget dort; der Seitenfilter mit denselben Daten in 7 Stufen entfaellt.
+  # Gesetzte Werte bleiben zum Abwaehlen sichtbar.
+  if request.page_type == 'collection' and collection.handle contains 'teppichboden' and filter.active_values.size == 0
+    if filter.param_name == 'filter.p.m.custom.meterpreis_bereich'
+      assign tp_fs_ausblenden = true
+    endif
+  endif
```

Folgen / Vorsicht:
- Die Kacheln erscheinen nur bei mindestens zwei Klassen mit Treffern (`tp-preisklassen.liquid`). Die Regel muss
  deshalb nur dort greifen, wo die Section im Template steht (z. B. `collection.teppichboden-*.json`); Kategorien
  ohne Kacheln (Kollektionen mit Handle „teppichboden", aber ohne Section) behalten sonst gar keinen Preisfilter.
  Vor Umsetzung: je Template prüfen, ob `tp-preisklassen` vorhanden ist (`grep -l tp-preisklassen templates/*.json`),
  und die Bedingung auf diese Handles beschränken statt auf `contains 'teppichboden'`.
- Handy: Dort sind die Kacheln die bequemere Bedienung; der Seitenfilter liegt im Aufklapper. Wirkung positiv.
- Alternative (größer, M): Seitenfilter auf dieselben 5 Stufen umstellen; braucht neue Filterwerte im Metafeld
  (`scripts/preisfilter-abgleich.mjs`, `BEREICHE`), also Datenänderung. Nicht empfohlen.
- Preislogik berührt das nicht: keine Preise, nur Darstellung (Skill `preislogik`).

## Prüfung nach Umsetzung
`npm run -s pruefen` (inkl. `qa/tests/tp-preisklassen.test.mjs`); Arbeitstheme: Teppichboden-Hauptkategorie und
eine Unterkategorie auf 390 px und 1440 px, Kachel klicken (Seitenfilter zeigt dann den gesetzten Wert, Abwählen
funktioniert), Kollektion ohne Kacheln behält den Filter.
