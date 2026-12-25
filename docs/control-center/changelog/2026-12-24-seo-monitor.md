## 2026-12-24 · Google-Suche (SEO): Rankingchancen, Doppelungen, Gewinner und Verlierer, Ruhezeiten

- **Geaendert:** Neue Ansicht „Google-Suche“ (`#/seo`, nur Inhaber) unter „Weitere Bereiche“, dazu das Skript
  `npm run seo:monitor`. Es rechnet mit festen Regeln aus Tabellen der Search Console, ohne KI. Die Ansicht führt keine
  Aufgaben, sondern verweist auf Werkbank und Technik. Daten älter als 35 Tage lösen einen Hinweis aus.
  Die Rankingchancen fassen Schreibweisen derselben Suche zusammen und ordnen nach Einblendungen, Nähe zu den vorderen
  Plätzen, Absicht und Nachfrage: Reihenfolgehilfe, keine Prognose. Doppelungen zeigen, ob beide Seiten gemeinsam im
  Ergebnis stehen oder sich Konkurrenz machen können. Der Abruf direkt
  bei Google (`--abrufen`, nur lesend) ist vorbereitet, aber noch nicht freigeschaltet.
- **Getestet:** `operations/tests/seo-monitor.test.mjs` (Zahlenformate, Datumsfalle, Regeln, leere Daten, Abruf mit
  ausgedachten Antworten), `docs/ai-dashboard/tests/seo-ansicht.test.mjs` (Ansicht, Rollen, keine Datendatei unter `docs/`).
  Sichtprüfung mit einer Datenkopie bei 1440, 390 und 360 px, hell und dunkel: nichts läuft seitlich über.
- **Risiken/Annahmen:** Die Search Console zeigt nicht alle Suchanfragen, und Doppelungen gibt es nur für Seiten mit
  eigenem Export. „Kartenpaket vermutet“ ist eine Annahme aus Platz und Seite. Der echte Abruf ist ungetestet, bis der
  Inhaber den Zugang freischaltet.
- **Naechste Stufe:** Zugang freischalten, danach ein wöchentlicher Mac-Dienst für den Abruf.
