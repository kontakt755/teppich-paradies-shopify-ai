## 2026-12-24 · Ladenpost: Fehlerhinweis nennt die Mail, mehrere stehen platzsparend

- **Anlass:** Drei P3 aus der Prüfung von PR 3593.
- **Geaendert:**
  - Der Hinweis nennt, worum es geht: „Ladenpost: Mail „Betreff“: Die Mail ist noch nicht verschoben.“ Ohne Betreff steht der
    Kunde da, beim Schreiben die Adresse. Gemeint ist die Mail beim Klick, auch wenn schon eine andere offen ist. Der Betreff kommt
    aus dem Laden-Postfach; aus kontakt@ kennt die Ansicht nur Zeitpunkte.
  - Beim Wechsel in einen anderen Bereich bleibt der Hinweis stehen; „Ladenpost:“ sagt, woher er kommt.
  - Bei mehreren Fehlern ist nur der neueste zu sehen, sein Knopf heißt „Schließen (2 weitere)“ und führt zum nächsten. Neue
    Fehler verdrängen keinen älteren mehr. Eine gelungene Aktion räumt weiter alle weg, die beim Klick schon standen, auch die
    verborgenen.
  - Fokus: Mit Maus oder Finger geschlossen, bleibt er im Textfeld. Mit der Tastatur geht er zum nächsten „Schließen“ und am Ende
    zurück ins Feld. Ein neuer Fehler nimmt niemandem das Textfeld weg.
- **Getestet:** `docs/ai-dashboard/tests/hinweis-bleibt.test.mjs`, `ladenpost-ansicht.test.mjs`. Vorfuehrung mit erfundenen Daten in
  Chromium bei 390 × 844 und 1440 × 900 px.
- **Risiken/Annahmen:** Echter Bildschirmleser, echtes Handy und Laden-PC sind nicht geprueft.
- **Nächste Stufe:** keine.
