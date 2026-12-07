## 2026-12-06 · Sekretär: Bestellvorschläge im Chat entscheidbar, Abgleich mit dem günstigeren Lieferanten

- **Geändert:** Jeder Bestellvorschlag kommt im Bündel als Block statt als eine Zeile, damit man ohne Shopify
  entscheiden kann (Inhaber 06.12.: „ein guter Sekretär bereitet alles vor“): Kopf mit Bestellnummer, Lieferant,
  Datum und Zahl der Positionen; je Position Menge, Artikel, Farbe, Maß, Einfassung, Artikelnummer und Hersteller
  (Hersteller nur, wenn er nicht der Lieferant selbst ist); Vorschlag mit Abholort und Grund; Alternativen.
  Unterzeilen sind eingerückt und zählen nicht als eigener Punkt; ist eine Zeile neu, kommt der ganze Block.
  „(für den Kettler)“ steht nur noch bei Maßware. Weiterhin nie Kunde, Anschrift, Telefon oder Preis.
  Neu `operations/lib/gegenstueck.mjs`: Ware von Lieferant C ist meist teurer als bei Lieferant A (Inhaber
  06.12.). Für jede C-Position sucht der Bestell-Assistent im Produkt-Lexikon aktive A-Ware derselben
  Produktgruppe mit gleichen Werten (Faser, Florhöhe, Rücken, Gesamtstärke) oder gleichem Hersteller und prüft,
  ob die bestellte Farbe dort vorkommt. Das Ergebnis steht als Zeile „Abgleich mit …“ im Block, ohne etwas
  umzubuchen.
- **Getestet:** `operations/tests/sekretaer.test.mjs` (Blockform, Unterzeilen, ganzer Block bei Teil-Neuheit),
  `operations/tests/gegenstueck.test.mjs` (gleiche Werte, gleicher Hersteller, Farbe, Archiv und andere Gruppe
  nie, nicht prüfbar), `operations/tests/bestell-assistent.test.mjs`, `npm test`, `npm run -s pruefen`.
  Vorschau mit echten Daten (Bestellungen vom 05./06.12.) lokal geprüft.
- **Risiken/Annahmen:** Der Abgleich ist ein Hinweis („vermutlich“), keine Gleichheit: zwei Teppichböden mit
  gleichen Werten können verschiedene Ware sein. Fehlt das Lexikon (`npm run dashboard` erzeugt es) oder hat das
  Produkt keine Vergleichswerte, steht „nicht prüfbar“. Ein Bündel wird länger; über 4000 Zeichen teilt es sich
  wie bisher.
- **Nächste Stufe:** Preise beider Lieferanten nebeneinander zeigen, sobald Einkaufspreise von A im Lexikon stehen
  (w-100).
