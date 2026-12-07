## 2026-12-07 · Suche findet auch erledigte Bestellungen und fertige Kunden

- **Geaendert:** Kunden › Suche sucht ab 2 Zeichen in allen Kunden statt nur „In Arbeit“; fertige Kunden bleiben blass mit „Fertig“ markiert, ein ausdrücklich gewählter Filter bleibt. Bestellungen: mit Suchtext klappt „Abgehakt / versandt“ auf, oben steht statt „Keine Treffer“ der Hinweis auf die erledigten Treffer darunter.
- **Getestet:** `npm run dashboard:test` und `npm test` grün, `npm run dashboard:pruefen` nur OK. Datenkopie, Suche „1120“: Bestellungen zeigt #1120 aufgeklappt (vorher „0 Bestellungen · Keine Treffer“), Kunden › Suche steht auf „Alle“.
- **Risiken/Annahmen:** Nur Anzeige, keine Schreibaktion. Die Bestelldaten selbst kamen schon aktuell (Sync alle 5 Minuten).
- **Nächste Stufe:** Abgeschlossene Bestellungen älter als 90 Tage stehen weiterhin nur in Shopify.
