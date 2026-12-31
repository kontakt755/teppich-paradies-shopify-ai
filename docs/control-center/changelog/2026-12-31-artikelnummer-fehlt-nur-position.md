## 2026-12-31 · Fehlende Artikelnummer haelt nur noch ihre Position an

- **Geaendert:** Fehlt einer offenen Position die Artikelnummer beim Lieferanten ("ohne Großhändler-ID"), steht weiter
  "Zuerst klären" da, aber die uebrigen Positionen derselben Bestellung laufen in den To-dos weiter (Bestellen,
  Nachhaken, Rausgeben), wie seit dem 24.12. beim fehlenden Lieferanten. Der Block "Musterautomatik" laesst nur noch die
  Muster weg, denen selbst die Artikelnummer fehlt.
- **Getestet:** Zwei neue Tests und zwei angepasste, ohne die Aenderung rot. Vergleich alt/neu am aktuellen
  Bestellexport: kein Unterschied, heute ohne Fall. `npm run pruefen`. Nicht geprueft: Anzeige im Browser.
- **Risiken/Annahmen:** Entscheidung vom 31.12.2026 ueber den Chat-Waechter (empfohlene Option, vorlaeufig, jederzeit
  aenderbar). "Wer wartet" zeigt weiter genau einen Schritt je Bestellung ("Zuerst klären"). Ein anderer roter Grund
  haelt die ganze Bestellung an wie bisher.
- **Naechste Stufe:** keine.
