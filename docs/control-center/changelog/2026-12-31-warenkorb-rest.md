## 2026-12-31 · Warenkorb und Kaufknopf: Maßposition geht ganz, wartender Klick kauft nichts Unbestätigtes, Kassenklick zählt einmal

- **Geändert:** Rest aus #2996 und #3566.
  - Wer einen Teppich nach Maß gleich nach dem Einlegen wieder entfernte, behielt manchmal den Kettelservice allein im Warenkorb, und der sperrte die Kasse. Jetzt gehen beide Zeilen immer zusammen. Auch ein Plus auf einem gerade dazugekommenen Artikel geht nicht mehr verloren.
  - Kaufknopf: Ist der vorige Artikel noch unterwegs und der Kunde hat schon etwas anderes gewählt, wartet der zweite Klick und folgt danach. Vorher zeigte der Knopf „hinzugefügt“, gesendet wurde nichts. Ändert sich die Auswahl beim Warten noch einmal, verfällt der Klick: Gekauft wird nur, was der Kunde bestätigt hat. Scheitert der vorige Artikel, bleibt dessen Meldung stehen.
  - Messung: Ein zweiter Tipp auf „Zur Kasse“, während der erste noch läuft, wird nicht mehr doppelt gezählt.
  - Befund zu zwei Tabs (#3566) steht in `docs/audits/2026-12-31-warenkorb-zwei-tabs.md`; dafür ist nichts geändert.
- **Getestet:** 15 neue Fälle, am alten Stand in Chromium und WebKit rot, jetzt grün (`qa/tests/warenkorb-massposition.test.mjs`, `qa/tests/kauf-waehrend-variantenwechsel.test.mjs`); `npm run -s pruefen`.
- **Risiken/Annahmen:** Preise und Mengen ändern sich nicht. Nicht im echten Shop und nicht am echten iPhone geprüft. Ändert ein Skript die Auswahl, während ein Klick wartet, verfällt der Klick ohne eigene Meldung; der Knopf zeigt wieder „In den Warenkorb“.
- **Nächste Stufe:** live erst ab 06.01.2027 im Paket mit #3604, #3712, #3725 und #3726, nach #3703. Ja des Inhabers vom 31.12.2026, sofern Prüfungen und Zweitprüfung ohne schweren Fehler sind.
