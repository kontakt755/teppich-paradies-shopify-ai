## 2026-12-23 · Verschnitt sichtbar, Auftragsbestätigungen gegen die Bestellung

- **Geaendert:**
  - Onlineshop (nur Inhaber): die Monatskarte nennt den Verschnitt – m² mehr bezahlt als verkauft, Anteil, Betrag im
    Einkauf. Nur Käufe, deren Beleg eine Fläche nennt; ohne Mehrfläche keine Zeile.
  - Neuer Befehl `npm run -s verschnitt`: bestellte gegen verkaufte Fläche je Bestellposition, mit Quelle
    (Rechnung/AB, gelesene AB, Bestellmaß, abgeleitet, gerechnet), Summen je Monat und Lieferant, rechnerische Reststücke.
  - Neuer Befehl `npm run -s belege -- ab-abgleich`: gelesene, fest zugeordnete Auftragsbestätigungen gegen Menge, Maß,
    Farbe und Liefertermin der Bestellposition; dazu fehlende, unbekannte und doppelt bestätigte Positionen.
  - Dasselbe Ergebnis kann neben „AB prüfen“ im Reiter Belege stehen: Schalter `belege -- schalter ab-abgleich scharf`,
    Standard **aus**.
  - Fehler behoben: Der Vorschlag „AB passt“ las das gespeicherte Bestellmaß unter falschen Feldnamen und kannte es
    deshalb nie. Jetzt zählt auch das Maß, das wir beim Kettler-Weg wirklich bestellt haben.
- **Getestet:** neue Tests `operations/tests/ab-abgleich.test.mjs` und `verschnitt.test.mjs`, Ergänzungen in
  `onlineshop-gewinn`, `onlineshop`, `lieferbelege` und `ab-zuordnung`; Gegenprobe: fünf Korrekturen einzeln
  zurückgebaut, jedes Mal rot. `npm run -s pruefen`. Beide Befehle nur lesend gegen den echten Datenstand gelaufen.
- **Risiken/Annahmen:** Reststücke sind gerechnet, niemand hat sie gemessen. Hat eine Bestellung mehrere Positionen und nur
  eine Gesamtfläche, wird nach verkaufter Fläche geteilt. Der AB-Abgleich sieht nur AB, die der Belegdienst schon
  gelesen und einer Bestellung zugeordnet hat; Lieferweg und Zuschläge prüft weiter ein Mensch.
- **Nächste Stufe:** Schalter `ab-abgleich` einschalten, wenn die Meldungen einige Wochen gestimmt haben.
