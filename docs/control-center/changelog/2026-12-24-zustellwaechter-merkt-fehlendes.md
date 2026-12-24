## 2026-12-24 · Zustellungs-Wächter vergisst einen fehlenden Beleg nicht mehr nach drei Tagen (#3636)

- **Geaendert:** Fehlte ein Beleg in verkauf@, wurde der Wächter nach drei Tagen von selbst grün, obwohl der Beleg nie
  angekommen war (Issue 3635). Jetzt merkt er sich Fehlendes und meldet es weiter, bis die Mail oder ihre nachgeleitete
  Kopie gefunden wird, höchstens 14 Tage ab der ersten Meldung. Danach endet die Meldung mit einer Zeile im Protokoll.
  Text und Weg der Meldung bleiben gleich.
- **Getestet:** `node --test operations/tests/zustellung-abgleich.test.mjs` 19 von 19, davon sieben neue mit erfundenen
  Daten; acht Rückbau-Proben, jede macht mindestens einen Test rot. `npm run -s pruefen` grün. Kein Lauf gegen die echten Postfächer.
- **Risiken/Annahmen:** Der Dienst bleibt bei einem nie gefundenen Beleg bis zu 14 statt 3 Tage rot. Was schon aus dem
  3-Tage-Fenster gefallen ist, bevor diese Fassung läuft, wird nicht nachträglich gemerkt.
- **Naechste Stufe:** keine.
