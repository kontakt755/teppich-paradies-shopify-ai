## 2026-11-30 · Ausschreibungen: Fristen auf „Heute“, keine Dubletten, „Ort ungeprüft“ (#2453)

- **Geändert:** „Heute“ erinnert beim Inhaber an Fristen: je offenem Verfahren mit Angebots- oder Zwischenfrist
  (z. B. Bieterfragen) in höchstens 7 Tagen eine Zeile, rot bei heute, morgen oder überschrittener Angebotsfrist.
  Ungeprüfte Treffer mit naher Frist stehen gebündelt in einer Zeile. Die Zeile „neu im Umkreis“ zählt nur noch,
  was weder einen eigenen Ordner hat noch schon in der Fristzeile steht. Ein Verfahren erscheint nicht mehr
  zugleich unter „Offen“ und „ungeprüft“, wenn im Kopfblock nur die Portalkennung steht. Treffer ohne Ortsangabe
  tragen „Ort ungeprüft“ und bleiben sichtbar. Die Shop-Kontrolle liefert keine Ausschreibungen mehr mit; die
  To-dos kommen aus der nur für den Inhaber abrufbaren Ausschreibungsliste.
- **Getestet:** neue Tests in `ausschreibungen.test.mjs` und `shop-start.test.mjs` (vorher rot, jetzt grün),
  Funktion lesend gegen die echten Daten, `npm run -s pruefen`, `npm run dashboard:pruefen`.
- **Risiken/Annahmen:** Zwischenfristen werden nur aus der Zeile `nebenfrist:` im Kopfblock gelesen, nicht aus den
  Tabellen weiter unten. Ob heute und morgen rot sein sollen, ist vorläufig so entschieden.
- **Nächste Stufe:** keine.
