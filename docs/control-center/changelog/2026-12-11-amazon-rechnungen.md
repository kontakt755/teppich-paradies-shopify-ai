## 2026-12-11 · Amazon-Rechnungen per eigener Chrome-Erweiterung

- **Geaendert:** Neue lokale Chrome-Erweiterung `operations/chrome-amazon-rechnungen` (Benutzer
  11.12.2026: Erweiterung statt Abo). Auf „Meine Bestellungen“ bei amazon.de laedt ein Klick die
  Rechnungs-PDFs der angezeigten Bestellungen nach `Downloads/Amazon-Rechnungen/`; Bestellungen ohne PDF
  stehen im Kasten. Rechte nur `downloads`, `storage` und amazon.de; kein Login, nichts an Dritte, laeuft
  nie von selbst. `belege:eingang` liest den Ordner zusaetzlich (Anbieter Amazon) und raeumt die Dateien
  nach dem Ablegen in den Dropbox-Eingang unter `abgelegt/`.
- **Getestet:** `operations/tests/chrome-amazon-rechnungen.test.mjs` (Bestellnummern, Popover-Adressen,
  PDF-Links, nur amazon.de, Manifest-Rechte), neuer Fall in `belege-eingang.test.mjs`,
  `npm run -s pruefen`. Auf amazon.de selbst nicht getestet: Die Browser-Steuerung der KI ist dort gesperrt,
  den ersten echten Lauf macht ein Mensch.
- **Risiken:** Aendert Amazon den Aufbau der Bestellseite, findet der Knopf keine Rechnungen; das zeigt
  der Kasten („Ohne Rechnung“). Entwicklermodus in Chrome muss an bleiben.
- **Nächste Stufe:** Nach dem ersten echten Lauf die Erkennung an die tatsaechliche Seite anpassen.
