## 2026-12-16 · Sekretär: halb so viele Nachrichten, Wichtiges fällt auf

- **Anlass:** Auswertung 09.–16.12.: 86 Nachrichten in 8 Tagen. Auf Zwischenberichte (11), Störungsmeldungen (9) und
  die tägliche Notizbuch-Liste (6) kam keine Reaktion, die Posteingang-Liste (bis 24 Punkte) wird seit 10.12. kaum genutzt.
- **Geändert:** Bericht nur noch um 8 Uhr, um 14 Uhr nur bei Neuem; 11 und 17 Uhr entfallen. SOFORT nur 8–20 Uhr und
  nie wegen Technik; Dienststörungen sind eine Zeile im Tagesbericht. Posteingang: Kurzliste mit höchstens 5 wichtigen
  Punkten, um 14 Uhr nur bei neuem Wichtigem, „Liste“ oder der Knopf zeigt alles. Sammelantworten („alle ja“) gelten nur
  für gezeigte Punkte. Notizbuch-Liste montags, sonst eine Zeile. „Kunden nachhaken“: 3 statt 15 Zeilen. Nur „zugestellt“
  ist keine Nachricht mehr. Reine Infos kommen ohne Ton (`leise`). WhatsApp-Anfragen stehen ganz oben im Bericht, sobald
  `whatsapp-antworten.mjs` `offeneFuerBericht` liefert.
- **Getestet:** `operations/tests/sekretaer.test.mjs`, `posteingang-fragen.test.mjs`, `notizbuch.test.mjs`,
  `sendungswaechter.test.mjs`; `npm run -s pruefen`.
- **Risiken/Annahmen:** Bestellvorschläge nach 14 Uhr kommen erst am nächsten Morgen; „Bestellvorschläge“ zeigt sie
  jederzeit. Eine nachts beginnende Störung steht erst um 8 Uhr im Bericht.
- **Nächste Stufe:** Nachrichten je Tag nach einer Woche erneut zählen.
