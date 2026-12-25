# Plakette „Unsere Empfehlung“ (Rundgang-Befund 4), nur Analyse

**Vergabe:** `blocks/_product-card-gallery.liquid:80-85`. Rein per Metafeld
`custom.empfehlung = true` (Inhaber 2026-11-04, „Empfehlungen des Ladens je
Preisklasse“). Auslauf (Tag `auslauf`) und Sonderposten (Tag `sonderposten`)
gehen vor. Es gibt keine Obergrenze, keine Regel je Kategorie und kein Ablaufdatum.
Sitz: links unten im Bild, also über dem Raumbild.

**Messung (Admin-API, lesend, 2026-12-17):** Das Metafeld ist nicht
admin-filterbar (`productsCount(query:"metafields.custom.empfehlung:true")`
liefert „not admin filterable“). Gezählt wurde deshalb an den jeweils ersten
100 Produkten der Kollektion, in Kollektionsreihenfolge (Stichprobe, keine Vollzählung):

| Kollektion | Produkte | Stichprobe | mit Empfehlung |
|---|---|---|---|
| teppichboden | 336 | 100 | 15 (alle in den ersten 17 Plätzen) |
| vinylboden-klickvinyl | 549 | 100 | 0 |
| vinylboden-klebevinyl | 508 | 100 | 0 |
| vinylboden-1 | 1236 | 100 | 0 |
| teppiche | 716 | 100 | 0 |

Befund: Die Plakette sitzt (in der Stichprobe) gebündelt auf den obersten
Plätzen von Teppichboden, 15 von 17 aufeinanderfolgenden Karten. Bei Vinyl und
Teppiche gibt es sie in den ersten 100 nicht. Das erklärt „fast jede Karte“ im
ersten Bildschirm der Kategorie Teppichboden, ist aber **kein** Wert für die
ganze Kategorie. Eine Vollzählung braucht alle Seiten (je Kollektion 4-13
Abrufe) oder eine Filterbarkeit des Metafelds (Definition in Shopify auf
„filterbar“ stellen).

## Vorschlag (Entscheidung des Inhabers, nichts umgesetzt)

1. **Daten statt Code:** je Preisklasse und Kategorie nur 3-4 Empfehlungen
   lassen, den Rest auf false/leer stellen (Massenänderung nach Skill
   `shopify-massendaten`, mit Rollback). Das trifft die Absicht von 2026-11-04.
2. **Zusätzlich Deckel im Theme** (falls Daten nicht gepflegt werden): Plakette
   nur auf den ersten N Karten je Raster, z. B. `closest.card_index <= 4`
   (Rasterposition ist in `_product-card-gallery.liquid` ohnehin Thema):

   ```liquid
   {%- elsif product.metafields.custom.empfehlung.value == true and card_index <= 4 -%}
   ```

   Nachteil: Position ändert sich mit Filter/Sortierung; ehrlicher ist 1.
3. **Plakette versetzen:** nach rechts oben ist durch Rabatt belegt, daher
   schmaler Text „Empfehlung“ oder nur Symbol, damit weniger Raumbild verdeckt wird.

Frage an den Inhaber: Soll „Unsere Empfehlung“ 3-4 Karten je Kategorie sein
(Daten bereinigen), oder soll die Plakette ganz entfallen?
