# Formfilter „Teppiche in Standardgrößen“ (Issue 3004)

Produkt-Metafeld `custom.form` (Liste aus einzeiligem Text, Filter im Admin freigegeben), Name „Form“.
Werte: `Rechteckig`, `Läufer`, `Rund`, `Fellform`. Ein Produkt mit mehreren Formen trägt alle Werte.

## Ableitung (nur belegt)

**Läufer nur nach Herstellerangabe (Benutzer 2026-12-15):** Die Artikelliste von Lieferant I hat die Spalte `Form` mit
`Rechteck`, `Läufer`, `Rund`, `Sonderform`. Zuordnung über die SKU (= `ARTIKELNR`) der Variante: hat mindestens eine Variante
des Produkts `Läufer`, trägt das Produkt den Wert `Läufer`. Die Maße verraten es nicht: 60 × 100 cm ist teils Läufer, teils
Rechteck; 80 × 150 und 80 × 250 cm sind durchgehend Läufer. Eine Größenregel ist deshalb verboten. Die Liste liegt nur lokal
(`~/teppich-paradies-analyse/lieferantendaten/`), `Sonderform` kommt im Shop nicht vor.

`Rund`, `Fellform` und `Rechteckig` kommen aus den Werten der Option `Größe`, nie aus Bild oder Titel:

| Größenwert | Form |
|---|---|
| `Ø … cm rund` (enthält `Ø` oder `rund`) | Rund |
| `… cm Fellform` | Fellform |
| `B × L cm` (Hersteller: Rechteck) | Rechteckig |

Produkte ohne Herstellerzeile (Eigenmarke, Kollektion eines Partners, 77 am 15.12.) bekommen keinen Läufer-Wert, bis die Quelle
der Ware die Form angibt. Unbekanntes Muster: nicht raten, als offenen Fall melden. **Oval** ist kein Wert: kein Beleg.

## Stand 15.12.2026

382 veröffentlichte Produkte der Kategorie befüllt (zuerst 197 nur rechteckig, 173 rechteckig und rund, 11 nur rund, 1 rund und
Fellform), Gegenprobe 382 von 382 gleich. Danach `Läufer` bei 295 Produkten ergänzt (123 Rechteckig und Läufer, 172 Rechteckig,
Läufer und Rund), Gegenprobe 295 von 295 gleich; Rollback unter `laeufer/rollback.json` (Altwerte zurückschreiben). Plan, Rollback (Werte löschen, dann Definition), `offen.json` und Schreibpakete
liegen lokal unter `~/teppich-paradies-analyse/formfilter-teppiche/`.

## Neue Produkte

Nach jedem Import in „Teppiche in Standardgrößen“ den Wert nach obiger Ableitung setzen (Läufer aus der Herstellerspalte `Form`) (`metafieldsSet`, Typ
`list.single_line_text_field`, Wert als JSON-Array-String, z. B. `["Rechteckig","Rund"]`) und per frischem Lesen gegenprüfen.
Ein Produkt ohne Wert fehlt im Formfilter, nicht in der Kategorie.

## Filter

Die Facette „Form“ wird in Search & Discovery → Filter angelegt (nur über die App-Oberfläche möglich). Das Theme zeigt sie über
`snippets/list-filter.liquid` ohne eigenen Code; die feste Folge Rechteckig, Läufer, Rund, Fellform setzt `snippets/tp-filter-folge.liquid`.
Ein Formfilter zeigt jedes Produkt mit mindestens einer Variante dieser Form (Läufer: 295 von 382, weil fast jedes Design 80 × 150 und 80 × 250 cm als Läufer führt); die Karte nennt dann alle Größen. Wer genau die Läufer-Maße sucht, kombiniert mit dem Größenfilter.
