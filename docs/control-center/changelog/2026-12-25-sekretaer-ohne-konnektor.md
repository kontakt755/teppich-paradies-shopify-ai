## 2026-12-25 · Der Sekretär beantwortet freie Fragen auch, wenn die Gmail-Verbindung von Claude fehlt

- **Geändert:** Freie Fragen per Telegram blieben liegen, sobald Claude beim Start keine Verbindung zu Gmail hatte, auch
  Fragen, die gar keine Mail brauchen. Jetzt startet derselbe Durchgang ohne diese Verbindung neu und liest das Postfach
  direkt (nur lesend). Einen Entwurf in Gmail legt er dann nicht an, sondern zeigt einen Mail-Vorschlag.
- **Getestet:** `operations/tests/sekretaer-postfach.test.mjs`; Suche und Lesen am echten Postfach (auch mit Umlaut);
  ein echter Claude-Start ohne Konnektor in einem Wegwerf-Ordner: Suche aufgerufen, kein Aufruf abgelehnt.
- **Risiken/Annahmen:** Bis der Ersatz startet, vergehen durch die Wiederholungen etwa zwei Minuten. Bei abgelaufener
  Claude-Anmeldung oder leerem Kontingent hilft er nicht.
- **Nächste Stufe:** Keine.
