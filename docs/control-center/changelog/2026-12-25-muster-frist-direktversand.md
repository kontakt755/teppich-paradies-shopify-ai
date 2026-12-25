## 2026-12-25 · Muster vom Hersteller gelten nach 5 Werktagen als „vermutlich beim Kunden“

- **Geändert:** Schickt der Hersteller ein Muster belegt direkt an den Kunden, steht die Bestellung 5 Werktage nach unserer
  Bestellmail auf „Muster vermutlich beim Kunden“ statt rot auf „bestellt und nicht da“ (Entscheidung des Inhabers).
  Wochenenden, bundesweite Feiertage, 24.12. und 31.12. zählen nicht; Restposten, ungeklärter Versandweg und Bestellungen
  ohne belegte Mail bleiben wie bisher. Neu unter „Etwas anderes ist passiert …“: „Kunde vermisst sein Muster“ – nur
  dann wird die Bestellung rot, bis der Rückruf erledigt ist. Die Nachfrage-Mail aus diesem Zustand hat einen eigenen
  Schalter (`npm run -s muster:nachfassen -- --direktmuster an`), Standard aus; ältere Muster bekommen nie nachträglich Post.
- **Getestet:** Fristrechnung mit gestellter Uhr (Weihnachten, Neujahr, Ostern), Schalter aus = keine Mail, Altfälle,
  kaputte Schalterdatei, gemischte Aufträge, vermisstes Muster; `npm run -s pruefen` grün. Mit einer Datenkopie
  nachgerechnet: Liste der fälligen Nachfragen bei ausgeschaltetem Schalter unverändert.
- **Risiken/Annahmen:** Die Frist ist eine Annahme. Verschickt der Hersteller gar nicht, fällt das erst auf, wenn der Kunde
  sich meldet.
- **Nächste Stufe:** Der Inhaber entscheidet, ob der Schalter für die Nachfrage-Mail eingeschaltet wird.
