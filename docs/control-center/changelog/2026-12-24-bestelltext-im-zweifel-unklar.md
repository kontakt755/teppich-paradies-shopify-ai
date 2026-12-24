## 2026-12-24 · Bestelltext aus Angebot: im Zweifel unklar statt ausgeblendet (Schalter weiter aus)

- **Geaendert:**
  - Nennt eine Arbeitsposition eine Ware („Teppichboden X 012 verlegen“), steht sie unter „Unklar“, auch wenn im selben Satz
    Rückbau oder Leisten vorkommen. Angebote ohne Bestellung stehen eingeklappt mit ihren Positionen unter der Liste.
  - Fertige Texte stehen oben, Angebote mit Lieferantenpost am Ende, darüber eine Zeile mit den Zahlen.
  - Maßteppiche gehen nur noch zum Kettler, wenn Form und Kettelung sicher lesbar sind (rechteckig, rundum). „Kreis“,
    „Kettelung entfällt“, „3seitig“, „R=20“, „6 lfm“ und jedes andere unbekannte Wort, Zeichen oder Maß ist unklar. Am Kettler-Text steht immer der Hinweis,
    Form, Fertigmaß und Kettelung mit dem Angebot zu vergleichen.
  - „Teppich einfassen“ und „Teppich ketteln, Sockelleisten montieren“ machen Teppichware unklar. Artikelnummer mit
    anderem Teppichnamen oder anderer Farbe in der Beschreibung ebenso.
  - Geladene Texte verschwinden nach dem Ausschalten beim nächsten Abruf (frühestens nach einer Minute).
- **Getestet:** `operations/tests/bestelltext-angebot.test.mjs`, `docs/ai-dashboard/tests/angebot-bestelltext-api.test.mjs`
  mit erfundenen Daten, mit dem alten Code rot; `npm run -s pruefen`;
  Sichtprüfung bei 390 und 1440 px als Inhaber, Mitarbeiter und „lesen“.
- **Risiken/Annahmen:** Ungewöhnliche Wörter führen eher zu „Unklar“ als zu einem falschen Text. Ein offener Tab, in dem
  niemand klickt, fragt nicht von selbst neu ab.
- **Nächste Stufe:** Einschalten entscheidet der Inhaber.
