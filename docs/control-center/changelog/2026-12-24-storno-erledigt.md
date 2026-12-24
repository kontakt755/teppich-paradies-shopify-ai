## 2026-12-24 · „Storno vom Lieferanten“ lässt sich wieder abhaken

- **Geaendert:** Unter Bestellungen steht bei der roten Ampel „Storno vom Lieferanten“ je Mail Lieferant, Datum,
  „Storno-Mail öffnen“ und „Storno erledigt“ (mit Rückfrage). Der Knopf stand nur im am 08.12. entfernten Reiter
  „Belege“; Klick und Speicherweg sind dieselben, an der Bestellung ändert sich nichts und es geht keine Nachricht raus.
  Ein offenes Storno bleibt auch an abgehakten und versendeten Bestellungen rot und in der offenen Liste. „Heute“ zählt
  Bestellungen statt Mails. So passen Zahl und Ampeln zusammen.
- **Getestet:** `bestell-ampel`, `bestellungen-arbeitsfilter` und `uebergabe-karte` (Tests des Control Centers), nur
  erfundene Daten. Bei 1440 und 390 px geklickt: 3 → 2 → 1 auf „Heute“ und in der Liste, kein seitliches Scrollen.
- **Risiken/Annahmen:** Zurücknehmen geht im Control Center nicht, deshalb die Rückfrage. Die Rolle „lesen“ sieht den
  Knopf nicht, der Server lehnt sie weiter ab.
- **Nächste Stufe:** keine geplant.
