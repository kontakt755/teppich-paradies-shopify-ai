# Startbilder Teppiche nach Maß (22.12.2026)

Ziel: Das erste Bild jeder Farbe zeigt den fertigen Teppich mit seiner Kante.

## Stand vorher (Admin-API, 562 Produkte, 4.973 Farben)

Gezählt je Farbe; Paspel und Cover sind eigene Produkte.

| Startbild | Farben |
|---|---:|
| Kante sichtbar | 2.272 |
| Raumbild ohne Kante | 2.026 |
| nur Material oder Designansicht | 657 |
| Restrollen (Kettelfoto oder Draufsicht) | 18 |

## Regel (`snippets/tp-mass-startbild.liquid`)

1. „Kettelecke“, „Teppichecke“ oder „| Ganzer Teppich“ (Handtuft ohne Einfassung)
2. „| gekettelte Kante“ oder „| Einfassung“, nicht die Rückseite
3. Raumbild, 4. Raumansicht (beide nur Vorlage `einfassung`)

Immer nur bei exakt gleichem Farbnamen. „Musterfoto (gekettelte Kante folgt)“ zählt nicht als
Kantenbild. Restrollen ohne Farbwahl brauchen „| Kettelecke“ im Alt-Text.

Sofortige Wirkung ohne neue Bilder: 52 Farben in `wunschmass-fertig` und 5 in `einfassung`.

## Neue Kantenbilder

Komposit: Der Teppich ist das echte Artikelfoto als ein Stück, nur Boden, Kante und Schatten stammen
aus einer Vorlage. Gemusterte Ware wird nicht gedreht, damit das Muster parallel zur Kante läuft.
Kennzeichnung `composite`. Freigegeben vom Benutzer am 22.12.2026, 2.275 Bilder an 198 Produkten live.

## Stand nachher (frischer Export nach dem Upload)

Die Einstufung ist hier feiner als oben: ganze Teppiche in der Draufsicht zählen einzeln.

| Startbild | vorher | nachher |
|---|---:|---:|
| Kante sichtbar | 2.287 | 4.627 |
| ganzer Teppich sichtbar | 121 | 69 |
| Raumbild ohne Kante | 2.026 | 38 |
| nur Material oder Design | 539 | 239 |

Kein vorhandenes Bild gelöscht, Varianten und SKUs unverändert (Abgleich beider Exporte).
Live geprüft: 24 Produktseiten auf 390 px (WebKit) und 1280 px (Chromium), 48 von 48 zeigen zuerst die
Kante, kein seitliches Überlaufen; Farbwechsel tauscht das Bild mit.

## Offen: 277 Farben

| Gruppe | Farben | Grund |
|---|---:|---|
| Handtuft-Designs | 142 | Herstellerfotos zeigen je Farbe nur einen Ausschnitt; kein Foto des ganzen Teppichs je Farbe |
| Läufer, Matten, Treppenkanten | 71 | keine Teppiche mit fester Einfassung, Kante wählt der Kunde oder es gibt kein Foto je Farbe |
| Sisal- und Kokosteppiche | 26 | kein Kantenfoto; Nutzungsvorgaben des Herstellers erlauben zum Teil keine Bearbeitung |
| zwei Cover-Linien | 21 | umgeschlagene Kante wirkt im Komposit ausgefranst |
| vier Flachgewebe- und Schlingenlinien | 17 | nur Makrofotos oder zu kleine Fotos, der Maßstab wäre falsch |
