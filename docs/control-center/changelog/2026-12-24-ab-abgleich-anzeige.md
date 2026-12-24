## 2026-12-24 · AB-Abgleich an der Bestellung sichtbar (Entwurf, Schalter bleibt aus)

- **Geaendert:** Mit Schalter `ab-abgleich` steht das Ergebnis an der Bestellung unter „Bestellungen“. Weicht die
  Auftragsbestätigung ab, wird die Bestellung gelb („AB weicht ab“) und steht unter „Wir sind dran“, mit jedem Punkt, „AB
  ansehen“ und „AB prüfen…“ (vorhandener Dialog). „Nicht ganz prüfbar“ und Hinweise stehen leise in einer Zeile, „passt“ nur
  als leises Zeichen mit dem Rat, den Rest selbst anzusehen (auch Lieferweg und Zuschläge). Warnfarbe nur für Abweichungen.
  Die Plakette „AB weicht ab“ steht auch da, wenn ein anderer Grund die Ampel gewinnt. Hat eine neuere AB eine frühere
  Abweichung nicht geklärt, bleibt diese sichtbar („Neuere AB noch nicht geprüft“). Ohne Schalter ändert sich nichts.
- **Getestet:** `bestellungen-arbeitsfilter`, `lieferbelege` und `ab-abgleich` (Tests), nur erfundene Daten. Schalter
  aus: Serverantwort und Ansicht zeichengleich mit main. Bei 1440 und 390 px angesehen, hell und dunkel.
- **Risiken/Annahmen:** Der Hinweis steht nur, solange die AB noch nicht als geprüft vermerkt und die Ware bestellt ist.
  Gilt eine AB für mehrere Bestellungen, stehen alle Punkte an jeder davon, mit dem Zusatz „gilt auch für …“.
- **Nächste Stufe:** Entscheidung des Inhabers über Ort und Schalter.
