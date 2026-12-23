## 2026-12-22 · Zuschnitt-Frist und Abholtermin überspringen Schließtage

- **Geändert:** Die interne Zuschnitt-Bitte nannte als Frist nur den nächsten Wochentag (am 23.12. also „Donnerstag, 24.12.“),
  der Wunsch-Abholtermin für die Spedition kannte Feiertage, aber nicht die Schließtage des Inhabers (am 23.12. → 24.12.,
  am 30.12. → 31.12.). Beide fragen jetzt dieselbe Quelle `operations/lib/ladentage.mjs`: Wochenende, gesetzliche Feiertage
  in Brandenburg und die Liste `LADEN_ZU` (24.12. und 31.12.2026). Neue Schließtage kommen nur dort hinein.
- **Getestet:** `node --test operations/tests/zuschnitt-bitte.test.mjs` (13 grün), `node --test operations/tests/versand-vorbereitung.test.mjs`
  (33 grün); neue Fälle: 23.12. → 28.12., 30.12. → 04.01., 00:30 Uhr Berlin am 23.12., normaler Dienstag, Freitag → Montag.
  Den Gesamtlauf macht die CI.
- **Risiken/Annahmen:** Samstag bleibt wie bisher ein geschlossener Tag für beide Fristen. Die Zuschnitt-Frist überspringt jetzt auch
  Feiertage (vorher nur Wochenende). Der Dienst muss nach dem Merge neu starten.
- **Nächste Stufe:** keine.
