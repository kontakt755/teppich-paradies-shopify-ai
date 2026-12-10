## 2026-12-07 · Musterlager: „Ist leer“ und „Wieder da“ am Tablet nicht mehr abgeschnitten

- **Geaendert:** Bei 641–1200 px Breite (Tablet, halbes Fenster) lagen die Knöpfe einer Musterlager-Zeile rechts außerhalb der Liste und wurden abgeschnitten. Sie stehen dort jetzt in einer eigenen Zeile unter Farbe, Fach und Bestand. Desktop (1440 px) und Handy (≤ 640 px) unverändert.
- **Getestet:** `dashboard:pruefen` für `einkauf?tab=musterlager`: vorher Elemente bis 1139 px (bei 1024) und 877 px (bei 800), nachher kein Überstand bei 1440, 1024, 800, 390, 360 px.
- **Risiken/Annahmen:** nur CSS in `stile/muster.css`.
- **Naechste Stufe:** keine.
