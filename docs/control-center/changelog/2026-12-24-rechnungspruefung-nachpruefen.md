## 2026-12-24 · Rechnungsprüfung: ungeprüfter Rest wird nachgeprüft (Vorgangsprüfung weiter ausgeschaltet)

- **Geaendert:** Fehlte für einen Teil einer Sammelrechnung noch die AB, prüft der Prüfer sie nach, sobald die AB
  kommt (bis 14 Tage nach der Rechnung), und meldet eine neue Abweichung noch einmal. Die Mail nennt, was noch ungeprüft ist. Tippfehler in der Einstellung stehen
  auf „Heute“ und in der Wochenzeile. Eine falsch gehende Uhr löst keine Mails über alte Rechnungen aus. Die Wochenzeile
  zählt ab der Prüfung statt ab dem Eingang, und „offen“ ist genau die Zahl der sichtbaren Zeilen; beides gilt auch
  ohne Vorgangsprüfung.
- **Getestet:** `operations/tests/rechnungspruefung-vorgang.test.mjs` (erfundene Belege, ganze Läufe in Wegwerf-Ordnern).
- **Risiken/Annahmen:** Eine AB, die mehr als 14 Tage nach der Rechnung kommt, wird nicht mehr herangezogen.
- **Nächste Stufe:** unabhängige Prüfung, dann Entscheidung des Inhabers über das Einschalten.
