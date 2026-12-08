## 2026-12-08 · Produktsuche: Herstellervergleich nur noch eindeutig und mit gleichen Kennwerten

- **Geaendert:** Der Kasten „Hersteller“ heißt jetzt „Gleiches Produkt beim Hersteller“ und
erscheint nur, wenn genau ein Herstellerprodukt belegt ist und jeder Kennwert, der auf beiden
Seiten steht, gleich ist (Florhöhe, Gesamthöhe, Nutzschicht, Poleinsatz-/Gesamtgewicht, Material,
Rücken, Breiten, Format; mindestens zwei). Die Materialschreibweise darf abweichen („recycelt PES“,
„RPES“, „PES“ = Polyester; PA = PA6, aber PA6 ≠ PA6.6), Farben müssen nicht zugeordnet sein.
Regel: `docs/ai-dashboard/lib/herstellervergleich.mjs`. Quelle ist die neue private Datei
`hersteller/vergleiche.json` (Recherche je Produkt mit Kennwerten aus dem Hersteller-Datenblatt),
gebaut mit `npm run -s hersteller:vergleiche -- <ordner>`; das Skript ruft jeden Link ab und lässt
nicht erreichbare weg. Die alte Linienzuordnung (`zuordnung.json`, „gemischt: …“) wird nicht mehr gezeigt.
Der Kasten nennt die geprüften Werte; Links heißen „Produktseite des Herstellers“ und
„Datenblatt des Herstellers (PDF)“ nach ihrem tatsächlichen Ziel.

- **Getestet:** `docs/ai-dashboard/tests/herstellervergleich.test.mjs` (Einheiten, Material-
Normalisierung, 11 mm ≠ 12,5 mm, Breiten, Format, Sammelzeilen, Links),
`lexikon-hersteller.test.mjs` (API, alte Zuordnung bleibt weg, Ausgabe escaped),
`npm run dashboard:test`, `npm run dashboard:pruefen`.

- **Risiken/Annahmen:** Deutlich weniger Produkte zeigen einen Hersteller – gewollt: Unklares fällt
weg. Ein einziger abweichender oder unlesbarer Wert lässt den Kasten verschwinden (auch Rundungen
wie 7,2 mm gegen 7 mm). Ohne `vergleiche.json` bleibt der Kasten überall weg.

- **Nächste Stufe:** Offene Linien (Eigenmarken, „gemischt“, fehlende Datenblätter) gezielt beim
Hersteller nachrecherchieren und mit demselben Skript nachtragen.
