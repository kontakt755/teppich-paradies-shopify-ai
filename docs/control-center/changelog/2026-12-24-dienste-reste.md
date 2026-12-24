## 2026-12-24 · Fehlende Angabe für das Speditionsportal wird gemeldet

- **Geaendert:** Fehlt in der privaten Konfiguration des Speditionsportals eine Anmeldeangabe, kommt einmal je Störung eine
  Telegram-Meldung mit dem Namen des Feldes, nie mit einem Wert – auch wenn gerade keine Sendung wartet. Bisher stand das nur
  im Dienstprotokoll. Der Vertraulich-Guard erkennt Kundendaten jetzt auch mit geschütztem Leerzeichen (Zeichen, `&nbsp;`, Escape).
- **Getestet:** `operations/tests/gel-portal.test.mjs`, `qa/tests/vertraulich-guard.test.mjs` (neue Tests vorher rot, erfundene
  Daten), Guard über den ganzen Bestand: kein neuer Treffer.
- **Risiken/Annahmen:** Kein Aufruf am echten Portal. Einzelne Nachnamen sucht der Guard weiter nicht: gemessen 16.410 Treffer im
  Bestand, nur nach Anrede oder „Kunde“ 6, alle erfundene Beispiele.
- **Naechste Stufe:** Keine.
