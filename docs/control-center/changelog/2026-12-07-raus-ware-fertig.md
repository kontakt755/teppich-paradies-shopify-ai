## 2026-12-07 · Kundenliste: Ware auf „raus“ zählt als fertig

- **Geaendert:** Entscheidung des Inhabers („Nur Ware“): Eine Bestellung gilt in der Kundenliste als fertig, wenn alles erledigt ist – oder wenn alle Positionen auf „raus“ stehen, keine davon ein Muster ist und keine Verlegung gebucht ist (`auftragFertig` in `operations/lib/bestellliste.mjs`). Musterbestellungen bleiben bis zum Nachfassen in Arbeit. Gilt für Filter „In Arbeit“/„Fertig“, Sortierung, die Plakette und die Haken an den Bestellnummern. Die Bestellungen-Ansicht und der Auftragsstatus selbst bleiben unverändert.
- **Getestet:** neuer Fall in `operations/tests/bestellliste.test.mjs` (Ware, Muster, Verlegung, geliefert); `npm test`; `npm run dashboard:pruefen` auf der Datenkopie (Kunden › Suche, Filter In Arbeit und Fertig, 1440 und 390 px). Auf den echten Daten stehen rund ein Sechstel weniger Kunden unter „In Arbeit“.
- **Risiken/Annahmen:** Montage hat in den Bestelldaten kein eigenes Feld; erkannt wird nur die gebuchte Verlegung (Attribut „Verlegung“).
- **Nächste Stufe:** keine.
