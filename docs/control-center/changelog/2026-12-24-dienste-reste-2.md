## 2026-12-24 · Fehlendes Passwort und kaputte Datei beim Speditionsportal werden gemeldet

- **Geaendert:** Fehlt das Passwort im Schlüsselbund oder ist die private Konfiguration nicht lesbar, kommt wie bei einer
  fehlenden Angabe einmal je Störung eine Telegram-Meldung, für Upload und Abholung zusammen. Ist es behoben, gilt ein
  späterer Ausfall als neue Störung. Fehlertexte des Portals zeigen statt einer Anmeldeangabe nur noch den Feldnamen.
  Der Vertraulich-Guard nennt die Spalte jetzt auch nach geschütztem Leerzeichen, Umlaut und Akzent richtig.
- **Getestet:** `operations/tests/gel-portal.test.mjs`, `qa/tests/vertraulich-guard.test.mjs` (neue Tests vorher rot, erfundene Daten).
- **Risiken/Annahmen:** Kein Aufruf am echten Portal und keine echte Zustellung. Ein gesperrter Schlüsselbund gilt als fehlendes
  Passwort; bemerkt wird das bei der nächsten Abfrage (Upload, sonst Abholung alle 30 Minuten von 7 bis 20 Uhr).
- **Naechste Stufe:** Keine.
