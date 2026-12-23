## 2026-12-23 · Bestelltext aus angenommenem Angebot (Schalter aus), Liste fehlender Belege

- **Geaendert:**
  - Neuer Reiter „Aus Angebot“ unter Bestellen: je Lieferant ein Bestelltext zum Kopieren aus angenommenen
    Lexware-Angeboten (Artikel, Farbe, Menge, Kommission, Kettelmaß in der Referenz, Hinweis „erst prüfen, ob schon
    bestellt“). Uneindeutiges steht unter „Unklar“ mit Grund. Der Reiter ist aus, bis `bestelltexte` in
    `lexware-angebote/einstellungen.json` auf `true` steht.
  - `npm run -s angebot:bestelltext`: dasselbe im Terminal.
  - `npm run -s belege:fehlen -- --monat JJJJ-MM`: Abbuchungen ohne Beleg, nur lesend. Die Rechnung der Belegmappe
    wurde dafür herausgelöst, ihr Ergebnis bleibt gleich.
  - `dashboard:pruefen` löst Links in der Datenquelle beim Kopieren auf; vorher konnte die Prüfkopie über einen Link in
    den echten Ordner schreiben. Neue Tests legen Daten nur über `operations/tests/_tempordner.mjs` ab.
- **Getestet:** `operations/tests/bestelltext-angebot.test.mjs`, `operations/tests/belege-fehlen.test.mjs`,
  `docs/ai-dashboard/tests/angebot-bestelltext-api.test.mjs`, alle mit erfundenen Daten; `npm run -s pruefen`;
  Sichtprüfung bei 390 und 1440 px mit erfundenen Daten.
- **Risiken/Annahmen:** Artikel, die nur im Laden verkauft werden, stehen nicht im Lexikon und bleiben „Unklar“.
  Angenommene Angebote holt noch kein Dienst ab; der Stand steht über der Liste.
- **Nächste Stufe:** private Zuordnung der Laden-Artikel zu Lieferanten, danach Abruf der angenommenen Angebote.
