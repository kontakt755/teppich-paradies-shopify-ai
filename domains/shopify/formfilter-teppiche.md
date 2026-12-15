# Formfilter „Teppiche in Standardgrößen“ (Issue 3004)

Produkt-Metafeld `custom.form` (Liste aus einzeiligem Text, Filter im Admin freigegeben), Name „Form“.
Werte: `Rechteckig`, `Rund`, `Fellform`. Ein Produkt mit eckigen und runden Größen trägt beide Werte.

## Ableitung (nur belegt)

Aus den Werten der Produktoption `Größe`, nie aus Bild oder Titel:

| Größenwert | Form |
|---|---|
| `Ø … cm rund` (enthält `Ø` oder `rund`) | Rund |
| `… cm Fellform` | Fellform |
| `B × L cm` | Rechteckig |

Unbekanntes Muster: nicht raten, als offenen Fall melden. **Läufer und Oval sind bewusst keine Werte:** weder Titel noch Tags
noch Größenwerte belegen sie, und die Größenregel „Breite bis 100, Länge ab 200 cm“ träfe 262 von 382 Produkten.
Sie kommen erst, wenn der Inhaber entscheidet, woran sie erkannt werden.

## Stand 15.12.2026

382 veröffentlichte Produkte der Kategorie befüllt (197 nur rechteckig, 173 rechteckig und rund, 11 nur rund, 1 rund und
Fellform), Gegenprobe 382 von 382 gleich. Plan, Rollback (Werte löschen, dann Definition), `offen.json` und Schreibpakete
liegen lokal unter `~/teppich-paradies-analyse/formfilter-teppiche/`.

## Neue Produkte

Nach jedem Import in „Teppiche in Standardgrößen“ den Wert nach obiger Tabelle setzen (`metafieldsSet`, Typ
`list.single_line_text_field`, Wert als JSON-Array-String, z. B. `["Rechteckig","Rund"]`) und per frischem Lesen gegenprüfen.
Ein Produkt ohne Wert fehlt im Formfilter, nicht in der Kategorie.

## Filter

Die Facette „Form“ wird in Search & Discovery → Filter angelegt (nur über die App-Oberfläche möglich). Das Theme zeigt sie über
`snippets/list-filter.liquid` ohne eigenen Code; die feste Folge Rechteckig, Rund, Fellform setzt `snippets/tp-filter-folge.liquid`.
Ein Filter „Rund“ zeigt jedes Produkt mit mindestens einer runden Größe; die Karte nennt dann alle Größen („auch rund“).
