## 2026-12-06 · Freigabe-Liste: liegen gebliebene Karten (Vertretung)

- **Geändert:** Eine Karte, die jemand mit „Ich kümmere mich“ übernommen hat und die 2 Werktage (Mo–Sa) ohne Haken
  liegt, steht wieder bei den freien Karten: „Liegt seit 3 Werktagen bei … – bitte übernehmen“ (gelb). Wer sie
  hat, sieht bei sich „liegt seit … Werktagen“. Der Sekretär-Bericht meldet „Übernommen, aber liegen geblieben“
  mit den Nummern, ohne Namen. Übernimmt jemand anderes, beginnt die Zählung neu.
- **Getestet:** `operations/tests/freigabe-liste.test.mjs` (Werktage, Sonntag zählt nicht, Neustart beim
  Übernehmen), `docs/ai-dashboard/tests/vorbereitet-liste-ansicht.test.mjs` (Reihenfolge, Zeile),
  `npm test`, `npm run -s pruefen`, `npm run dashboard:pruefen`.
- **Risiken/Annahmen:** 2 Werktage sind vorläufig gewählt (Konstante `LIEGT_AB_WERKTAGEN`). Feste Vertreter je
  Person gibt es nicht – bei wenigen Leuten im Laden reicht „wer Zeit hat, übernimmt“.
- **Nächste Stufe:** Messung um den 17.12.2026: wie oft Karten liegen bleiben.
