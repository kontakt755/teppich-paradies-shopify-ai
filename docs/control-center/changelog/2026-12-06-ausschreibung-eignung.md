## 2026-12-06 · Ausschreibungen: Eignungs-Vorprüfung aus den Vergabeunterlagen

- **Geändert:** Nach jedem Suchlauf werden neu abgelegte Vergabeunterlagen ohne KI gelesen; je Verfahren entsteht
  `EIGNUNG.md` mit den Ausschluss-Stellen (Mindestumsatz, Beschäftigte, Referenzen, Präqualifikation, Versicherung,
  Sicherheiten, Ortstermin, Tariftreue, Nachunternehmer, Nebenangebote, GAEB, Fristen) samt Fundstelle und dem
  Vergleich mit unseren Eckdaten („KRITISCH“, wenn die Forderung darüber liegt). Die Checkliste neuer Pakete weist
  darauf hin. Von Hand: `npm run -s ausschreibungen:eignung -- <ordner>`. Das Control Center ändert sich nicht.
- **Getestet:** `operations/tests/ausschreibung-eignung.test.mjs`, `ausschreibung-paket.test.mjs`; Probelauf auf
  einer Kopie zweier echter Verfahren (82 Dateien, 4 s): Mindestumsatz 200.000 €, Haftpflicht 5 Mio. € und
  „drei Referenznachweise“ richtig erkannt. `npm test`, `npm run -s pruefen`.
- **Risiken/Annahmen:** Muster statt Verständnis: eine Forderung in ungewöhnlicher Formulierung oder im Scan fehlt –
  deshalb „Nicht gefunden“ ausdrücklich als „trotzdem prüfen“ beschriftet. Eigene Eckdaten (Umsatz, bestätigte
  Referenzen, Deckungssumme) fehlen noch.
- **Nächste Stufe:** Kritische Forderung als Karte in der Freigabe-Liste, falls die Datei allein übersehen wird.
