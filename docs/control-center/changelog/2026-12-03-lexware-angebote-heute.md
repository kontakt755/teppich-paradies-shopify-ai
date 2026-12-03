## 2026-12-03 · Lexware-Angebote: Kennzahlen und Hinweis auf „Heute“

- **Geändert:** Über der Nachfassliste (Kunden › Angebote) steht eine ruhige Zeile: wie viele Angebote offen sind
  und zusammen wert, wie alt sie im Schnitt und das älteste sind, dazu die Abschlussquote der letzten 12 Monate
  (angenommen gegen abgelehnt) und zwei Knöpfe „älteste zuerst“ / „höchste zuerst“ (w-486). Auf „Heute“ nennt
  die Inhaber-Zeile „N Angebote nachfassen“ mit Link zur Liste, sobald eins dran ist (w-515, erster Schritt) –
  ein Teil der vorhandenen Zeile, keine neue Karte und kein zusätzliches To-do (w-506). Die Abschlussquote
  rechnet der Abruf (`abschlussAusLexware`), wenn die Routine neben den offenen auch angenommene und abgelehnte
  Angebote holt; ohne sie zeigt die Zeile keine Quote.
- **Getestet:** `npm run dashboard:test`, `npm test`, `npm run dashboard:pruefen`; neue Tests
  `tests/lexware-kennzahlen.test.mjs` und Quote in `operations/tests/lexware-angebote.test.mjs`.
- **Risiken/Annahmen:** nur Inhaber (Lexware ist `NUR_INHABER`); Lexware wird weiter nur gelesen. Die Quote hängt
  am Angebotsdatum; abgelehnte Angebote wurden am 02.10.2026 gesammelt umgestellt, die Quote ist daher ein
  Anhaltspunkt, keine Entscheidungszeit.
- **Nächste Stufe:** übrige Fälle aus w-515 (Bewertungen, Termine, Baustellendoku, Werbung) nach w-506 bündeln.
