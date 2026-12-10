## 2026-12-09 · Kennzahlen: Karte „WhatsApp-Dolmetscher“

- **Geändert:** Neue, nur lesende Karte auf Kennzahlen (nur Inhaber) unter dem Systemzustand. Sie zeigt, ob der Dolmetscher-Dienst läuft (nur bei Stillstand rot), die letzten 10 Vorgänge mit Zeit, Auftrag oder Antwort (mit Sprache), Person, deutschem Text und Ergebnis (Fehler mit Grund im Klartext) sowie den Stand der beiden WhatsApp-Vorlagen bei Meta (freigegeben, wird geprüft, abgelehnt). Ohne Protokoll steht ein Leerzustand. Neu: `GET /api/dolmetscher/stand` (nur Inhaber, nicht in der write-Liste), `lib/dolmetscher.mjs`, `ansichten/insights/dolmetscher.mjs`.
- **Getestet:** `node --test docs/ai-dashboard/tests/dolmetscher-karte.test.mjs` (11 von 11: Aufbereitung, API mit Wegwerf-Ordner, Rollen 403/200, Darstellung), `npm run dashboard:test`, `npm test`, `npm run dashboard:pruefen`.
- **Risiken/Annahmen:** Der Vorlagenstatus braucht den Meta-Zugang auf dem Mac; fehlt er oder scheitert die Abfrage, steht die Zeile einfach nicht da. Das Protokoll wird nur am Dateiende gelesen (256 KB). Der Dienstzustand kommt aus `launchctl list` des angemeldeten Benutzers.
- **Nächste Stufe:** keine geplant.
