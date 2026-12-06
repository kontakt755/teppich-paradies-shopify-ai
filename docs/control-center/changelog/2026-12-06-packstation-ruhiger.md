## 2026-12-06 · Packstation: ruhiger Kopf, erste Karte höher

- **Geändert:** Ansichtswahl als Reiterleiste statt drei Knöpfen (eine Zeile auch bei 390 px). „Wichtig beim Packen“ als leise Zeile ohne blauen Kasten. Statuskacheln in einer Reihe (Handy: eigene wischbare Leiste). Umschlag-Filter eingeklappt unter „Umschlag filtern“, offen bei aktivem Filter. Suche, „Eigene Aufkleber…“ und Druckknöpfe (jetzt klein) in einer umbrechenden Zeile. Karten: Bestellnummer als fetter Text, Plaketten „Muster liegt im Umschlag“ und „Umschlag vorbereitet“ leise umrandet, nur „x von n Mustern schon im Umschlag“ bleibt Bernstein. Zahlen, Ampeln und alle data-Attribute unverändert.
- **Getestet:** dashboard:test 1815/1815, npm test 7154/7154, Sichtprüfung 1440/390 px hell und dunkel ohne Überlauf; erste Karte bei 390 px von 737 px auf 557 px.
- **Risiken/Annahmen:** Bei geschlossenem Umschlag-Filter ist der Weg zu „Diese n Umschläge vorbereiten“ einen Klick länger. Das Ziel unter 450 px ist am Handy nicht erreicht (drei Werkzeugzeilen bleiben).
- **Nächste Stufe:** Druckknöpfe am Handy in ein Menü bündeln, falls die erste Karte noch höher soll.
