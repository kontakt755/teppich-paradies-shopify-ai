## 2026-12-25 · Dienste, die laufen, aber nichts mehr verarbeiten, werden gemeldet

- **Geändert:** Vier Mac-Dienste (Lieferbelege, Antwort-Entwürfe, Nachfass-Mails, Service-Anfragen) meldeten auch dann „ok“,
  wenn sie tagelang nichts fanden, etwa weil ein Filter nicht mehr greift. Jetzt zählt, wann sie zuletzt wirklich etwas
  verarbeitet haben. Nach mehr als 4 bis 15 Ladentagen ohne Arbeit steht der Dienst mit Begründung in der Shop-Kontrolle.
- **Getestet:** `operations/tests/leerlauf.test.mjs`; an den echten Daten seit Oktober zurückgerechnet: keine Fehlmeldung,
  solange der Dienst eingeschaltet war.
- **Risiken/Annahmen:** Die Fristen beruhen auf gut zwei Monaten Betrieb. In einer sehr ruhigen Zeit kann eine Meldung zu
  Unrecht kommen; dann die Frist am Dienst anheben.
- **Nächste Stufe:** Keine.
