## 2026-12-15 · Lexikon zeigt „Gibt es auch bei“ (weitere Bezugsquellen je Produkt)

- **Geaendert:** Am Produkt im Lexikon steht jetzt ein Kasten „Gibt es auch bei“, wenn dieselbe Ware zusätzlich bei einem anderen Händler liegt: Händlername, Artikelnummer, Link zur Artikelseite und die Kennwerte, die zum Datenblatt passen. Die Einträge stehen in der privaten Datei `lexikon/auch-bei.json` (Schlüssel = Produkt-Handle); der Code kennt keinen Lieferantennamen. Es zählen nur belegte Einträge (Lieferant plus Artikel), Links nur mit https.
- **Getestet:** `node --test docs/ai-dashboard/tests/auch-bei.test.mjs` (3 Tests grün), `node --check` auf Server und Ansicht.
- **Risiken/Annahmen:** Fehlt die Datei oder der Handle, bleibt der Kasten weg. Die Farbzuordnung steht nur, wo sie belegt ist (z. B. aus einer Bestellung).
- **Naechste Stufe:** Abgleich des gesamten Händlerkatalogs gegen unsere Produkte, Einträge nur bei 100 % passenden Kennwerten.
