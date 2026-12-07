## 2026-12-07 · Kundenliste zeigt Bestellnummern und nächsten Schritt

- **Geaendert:** Jede Zeile unter Kunden › Suche zeigt alle Bestellnummern des Kunden (neueste zuerst, höchstens fünf, Rest als „+N weitere“); erledigte Bestellungen leiser mit Haken, eine zur Suche passende Nummer hervorgehoben und vorn. Bei Kunden in Arbeit steht darunter der dringendste nächste Schritt aus der Zeitleiste, bei Problem/Nachhaken farbig. Rechts nur noch das Datum der letzten Bestellung (die Nummer steht links).
- **Getestet:** `operations/tests/bestellliste.test.mjs` (neuer Fall: Nummernliste offen/erledigt, Testbestellungen ausgenommen), `npm run dashboard:test`, `npm run dashboard:pruefen` auf der Datenkopie (Suche, Suche nach 1120, Filter Fertig; 1440 und 390 px, kein Überlauf).
- **Risiken/Annahmen:** „Erledigt“ je Bestellung folgt derselben Regel wie der Kundenfortschritt (alle Positionen erledigt); Bestellungen ohne nachverfolgbare Positionen zählen als offen.
- **Nächste Stufe:** Nummer anklickbar direkt zur Bestellung in der Akte, falls gewünscht.
