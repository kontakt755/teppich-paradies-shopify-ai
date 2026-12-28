## 2026-12-24 · AB-Abgleich: ein Stück für mehrere Kettelteppiche ist kein Fehler mehr (Schalter bleibt aus)

- **Geaendert:** Bestätigt der Lieferant ein großes Stück, aus dem unser Kettler die Teppiche schneidet, meldet der
  AB-Abgleich „passt“, sobald alle Fertigmaße mit Zugabe zusammen hineinpassen. Ist das Stück deutlich länger als nötig,
  steht das als Hinweis da, ab 50 cm weiter als Abweichung. Steht auf der AB nur eine Fläche, zählt die bestellte Fläche
  statt der verkauften. Am Vermerk „bestellt“ steht jetzt die richtige Stückzahl (bisher die Fläche, z. B. 300 statt 1).
- **Getestet:** neue Tests in `operations/tests/ab-abgleich.test.mjs`, `ab-zuordnung.test.mjs` und `lieferanten.test.mjs`
  mit erfundenen Daten. Lesender Lauf über 45 Tage echter Auftragsbestätigungen: vorher 5 Abweichungen, 4 davon
  Fehlalarme; nachher 1 Abweichung, und das ist die echte.
- **Risiken/Annahmen:** Die Regel greift nur, wenn genau eine AB-Zeile diese Ware nennt. Zwei Rohstücke für mehrere
  Teppiche meldet der Abgleich weiter als Abweichung. Velours und Hochflor werden nie gedreht gerechnet.
- **Nächste Stufe:** Entscheidung des Inhabers über den Schalter; um den 20.01.2027 die Hinweise auszählen.
