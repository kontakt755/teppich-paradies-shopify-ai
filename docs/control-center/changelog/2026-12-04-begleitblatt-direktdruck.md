## 2026-12-04 · Packstation: Begleitblatt direkt aus dem Drucker

- **Geaendert:** „Alles drucken“ nach „Ganzes Paket auf einmal“ schickt das Begleitblatt per `lp` direkt an den Standarddrucker am Mac (oder `TP_BEGLEITBLATT_DRUCKER`), ohne Tab und Druckdialog – auch vom Handy aus. Neuer Schreibpfad `POST /api/kunden/muster-begleitblatt-druck` (Rolle „lesen“ 403). Geht der Druck schief, sagt die Seite es und das PDF bleibt am Umschlag abrufbar.
- **Getestet:** `muster-begleitblatt.test.mjs`: PDF geht an den Drucker, Rolle „lesen“ 403, Druckerfehler 502; `npm run -s pruefen` grün.
- **Risiken/Annahmen:** Gedruckt wird auf dem Standarddrucker des Macs, auf dem das Control Center läuft (derzeit EPSON ET-8500).
- **Nächste Stufe:** Direktdruck auch für die übrigen Begleitblatt-Knöpfe, wenn er sich bewährt.
