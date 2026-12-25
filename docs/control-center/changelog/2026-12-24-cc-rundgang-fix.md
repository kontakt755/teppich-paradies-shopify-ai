## 2026-12-24 · „Heute“ und Bestellliste sagen dasselbe, Angebote nachfassen auch für Mitarbeiter

- **Geaendert:** „Heute“ zeigt bei offenem Storno vom Lieferanten Plakette und Handgriff wie die Bestellliste statt „Beim Lieferanten
  bestellt“; die Bestellung steht vor denen, die nur warten. Mitarbeiter sehen dort jetzt Angebote zum Nachfassen, die Rolle „lesen“
  nicht; wer auf unsere Antwort wartet, steht rot mit eigener Zahl. Kleine Fehler: Aufklappbares hat wieder einen Pfeil, die Felder
  unter „Angebote“ sind normal hoch, der Bestelltext aus einem Angebot ist ganz zu sehen. AB-Abgleich (Schalter bleibt aus):
  „AB prüfen…“ zeigt den richtigen Lieferweg und nennt die gefundene Abweichung, „Heute“ zeigt „AB weicht ab“, und statt „(+1)“
  steht „und 1 weiterer Hinweis“.
- **Getestet:** `npm test`, jeder Punkt mit Rückbau-Nachweis. Browser mit erfundenen Daten bei 390 und 1440 px als Inhaber,
  Mitarbeiter und „lesen“, vorher und nachher. Ohne Storno, Angebote und Schalter sind „Heute“ und „Bestellungen“ unverändert.
- **Risiken/Annahmen:** Ist der Einkaufsstand nicht lesbar, öffnet „AB prüfen…“ nicht, sondern meldet das. Keine neuen Rechte:
  Es gilt dieselbe Rollenregel wie in der Angebotsliste.
- **Nächste Stufe:** Wortlaut und Länge der Erklärtexte unter „Angebote“ entscheidet der Inhaber.
