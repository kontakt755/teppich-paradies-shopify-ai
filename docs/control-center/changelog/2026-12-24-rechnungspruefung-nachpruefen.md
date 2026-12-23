## 2026-12-24 · Rechnungsprüfung: ungeprüfter Rest wird nachgeprüft (Vorgangsprüfung weiter ausgeschaltet)

- **Geaendert:** Fehlte für einen Teil einer Sammelrechnung noch die AB, prüft der Prüfer sie 14 Tage lang nach und
  meldet eine neue Abweichung noch einmal. Die Mail nennt, was noch ungeprüft ist. Tippfehler in der Einstellung stehen
  auf „Heute“ und in der Wochenzeile. Eine falsch gehende Uhr löst keine Mails über alte Rechnungen aus. Die Wochenzeile
  zählt ab der Prüfung statt ab dem Eingang; das gilt auch ohne Vorgangsprüfung.
- **Getestet:** `operations/tests/rechnungspruefung-vorgang.test.mjs` (erfundene Belege, ganze Läufe in Wegwerf-Ordnern).
- **Risiken/Annahmen:** Nach 14 Tagen wird ein ungeprüfter Rest nicht weiter verfolgt.
- **Nächste Stufe:** unabhängige Prüfung, dann Entscheidung des Inhabers über das Einschalten.
