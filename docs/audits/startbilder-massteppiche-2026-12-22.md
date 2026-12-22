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
Upload erst nach Sichtfreigabe, Kennzeichnung `composite`.
