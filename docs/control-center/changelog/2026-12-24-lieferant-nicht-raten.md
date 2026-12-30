## 2026-12-24 · Einkauf: ohne Lieferantenfeld wird der Lieferant nicht mehr geraten

- **Geaendert:** Fehlt an einer Variante der Lieferant, zählt aus den Altfeldern nur noch a. Jedes andere Altfeld ergibt
  „Lieferant nicht zugeordnet“: Die Position bleibt sichtbar, die Bestellmail hat keinen Empfänger und nennt den Grund.
  Die Regel steht an einer Stelle und gilt auch, wenn für einen Teppich nach Maß die Rolle gewählt wird.
- **Getestet:** `operations/tests/bestelluebersicht.test.mjs` (alle Altfelder, Vorrang von `einkauf.lieferant`, ganze Kette bis
  zur Bestellmail mit und ohne Rollenwahl). Vergleich alt gegen neu am Export vom 24.12.: keine Abweichung.
- **Risiken/Annahmen:** heute keine Variante und keine offene Position betroffen.
- **Naechste Stufe:** keine.
