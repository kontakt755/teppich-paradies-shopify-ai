## 2026-12-24 · Angebote nachfassen: Trockenlauf mit reinen Zahlen, Restpunkte der Prüfung

- **Geaendert:**
  - `npm run -s angebote:trockenlauf` rechnet den Abgleich, ohne zu schreiben, und gibt nur Zahlen aus. Mit `-- --nur AG…`
    für einzelne Angebote (Stichprobe).
  - „Unzustellbar: …“ zählt nicht mehr als Kundenantwort.
  - Steht die Adresse beim Kunden in Lexware, zählt seine Mail mit Angebotsnummer auch bei einer Lieferantendomain.
  - Ohne Zugang zu verkauf@ heißt es „nicht prüfbar“, auch wenn kontakt@ gelesen wurde.
  - Über der Liste steht, welche Antworten sie erkennt (nur bei eingeschaltetem Abgleich).
- **Getestet:** `docs/ai-dashboard/tests/angebote-trockenlauf.test.mjs`, nur erfundene Daten.
- **Risiken/Annahmen:** Schalter bleiben aus. Eine Mail von fremder Adresse ohne Angebotsnummer erkennt der Abgleich weiter nicht.
- **Naechste Stufe:** Routine um die Kontaktschritte ergänzen, Trockenlauf und Stichprobe, dann einschalten.
