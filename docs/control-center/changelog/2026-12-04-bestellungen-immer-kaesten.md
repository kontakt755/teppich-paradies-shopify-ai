## 2026-12-04 · Bestellungen: Kästen je Kunde in jeder Fensterbreite

- **Geaendert:** Die Bestellliste zeigt auch über 1100 px die Karten je Kunde statt der Tabelle. Vorher sah das breite App-Fenster anders aus als ein schmaleres Chrome-Fenster (Inhaber: überall die Kästen).

- **Getestet:** `npm run dashboard:test` grün, `npm run dashboard:pruefen` alle Ansichten OK, kein Überlauf (1440/1024/800/390/360 px); Desktop-Screenshot zeigt die Karten.

- **Risiken/Annahmen:** Tabellen-Markup bleibt im HTML (nur ausgeblendet), Rückweg ist eine CSS-Zeile.

- **Nächste Stufe:** Tabellen-Markup entfernen, wenn die Karten sich bewährt haben.
