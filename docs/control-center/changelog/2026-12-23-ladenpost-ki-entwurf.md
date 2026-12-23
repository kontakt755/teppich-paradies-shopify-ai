## 2026-12-23 · Ladenpost: Entwurf von Claude mit belegten Fakten und Schutz vor erfundenen Zusagen

- **Geaendert:**
  - Der Entwurf bekommt einen Block „Belegte Fakten“: Öffnungs- und Sondertage (dieselben Dateien wie im Shop), passende
    Fragen und Antworten aus dem Shop, freigegebene Lexikon-Einträge, die Fakten des Ladens aus dem Privatordner
    (`whatsapp/antworten-wissen.md`), den Stand der Bestellungen in Worten für den Kunden und Links zum Verweisen.
    Aus kontakt@ weiterhin nur, dass und wann geantwortet wurde.
  - Nach dem Modell werden auch Zeitangaben („nächste Woche Dienstag“, „in zwei Wochen“, „morgen“, „um 10 Uhr“),
    Kosten- und Lieferzusagen („kostenlos“, „erstatten“, „übernehmen wir“, „auf Lager“, „ist unterwegs“) und
    Rechtliches („Garantie“) zu Platzhaltern, mit denen nicht gesendet werden kann. Stehen bleibt nur, was in den
    Stichworten steht oder wortgleich und im selben Zusammenhang in den Fakten; Rechtliches nur aus den Stichworten.
  - Über dem Text steht „Bitte prüfen: …“ mit allen offenen Platzhaltern; die Liste folgt beim Tippen.
- **Getestet:**
  - `operations/tests/ladenpost-entwurf-schutz.test.mjs` und `docs/ai-dashboard/tests/ladenpost-entwurf-api.test.mjs`
    mit einer Attrappe statt Claude: je Zusage-Art ein Fall, Gegenprobe mit belegten Fakten, kein kontakt@-Inhalt im
    Prompt, ohne Klick kein Aufruf.
- **Risiken/Annahmen:**
  - Der Abgleich mit den Fakten ist wortgleich, nicht sinngemäß: ein belegtes Datum kann in einem anderen Satz mit
    demselben Hauptwort stehen bleiben. Zu viel Markiertes ist gewollt, der Mitarbeiter liest vor dem Senden.
  - Fragen und Lexikon werden über gemeinsame Wörter ausgewählt; passt keine, fehlen sie einfach.
- **Nächste Stufe:**
  - Rückmeldung aus dem Laden, welche Markierungen stören; ggf. eigene Fakten-Datei für die Ladenpost.
