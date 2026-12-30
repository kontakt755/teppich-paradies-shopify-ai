## 2026-12-24 · Einkaufsmenge klaeren: fehlende offene Menge ueberall gleich behandelt

- **Geaendert:** Traegt eine Position gar keine offene Menge, gilt sie jetzt auch fuer Ampel und "Einkauf klaeren" als
  offen (`mengeZuKlaeren()` in `operations/lib/bestelluebersicht.mjs`), wie schon in den Warenbestellungen und den To-dos.
- **Getestet:** Je ein Test fuer beide Stellen mit Rueckbau-Probe; Vergleich am aktuellen Bestellexport ohne Unterschied;
  `npm run pruefen`.
- **Risiken/Annahmen:** Reine Anzeige. Die Bestelluebersicht setzt die Menge heute immer; es ist eine Absicherung.
- **Naechste Stufe:** keine.
