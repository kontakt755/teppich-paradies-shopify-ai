## 2026-12-07 · Sekretär: „B2 mail“ zählt als gezeigt, „Posteingang aufräumen“ legt Werbung ab

- **Geändert:** Wer per „B<n> mail“ die vorbereitete Bestellmail sieht, hat genau diese Fassung gesehen; ein späteres „B<n> ja“ wird angenommen (bisher nur nach dem Bündel – am 07.12. lehnte der Sekretär das Ja auf B2 deshalb ab). Vermerkt wird erst nach allen Befehlen einer Nachricht, ein „ja“ in derselben Nachricht wie „mail“ gilt also nie; eine gekürzte Vorschau zählt nicht. „Posteingang aufräumen“ per Telegram verschiebt jetzt Werbung und Newsletter nach „Werbung“ (Entscheidung Inhaber 04.12.) und lässt alles andere liegen, statt abzulehnen.
- **Getestet:** `operations/tests/bestell-assistent.test.mjs` (Vorschau, Ja danach, Ja in derselben Nachricht), `operations/tests/auszug-telegram.test.mjs`, `npm run -s pruefen -- --ohne themecheck`.
- **Risiken/Annahmen:** Die Vorschau zeigt die ganze Bestellmail (Empfänger, Ware, Abholort); das reicht als „gesehen“.
- **Nächste Stufe:** keine.
